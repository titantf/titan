import { timingSafeEqual } from "node:crypto";
import { zValidator } from "@hono/zod-validator";
import {
	type AuthSession,
	type AuthUser,
	getTrustedOrigins,
	hasRole,
	highestRole,
	type Role,
} from "@hype/auth";
import { GALLERY_VIDEO_PART_PATH } from "@hype/contracts/gallery-videos";
import { SPONSORED_MAP_PARTS_PATH } from "@hype/contracts/sponsored-map-uploads";
import {
	STAFF_ACCESS,
	type StaffAccessKey,
} from "@hype/contracts/staff-access";
import { MAP_PARTS_PATH } from "@hype/contracts/staff-map-adds";
import {
	type mongoose,
	type Profile,
	ProfileModel,
	SessionModel,
} from "@hype/db";
import { identifyUser } from "evlog/better-auth";
import type { EvlogVariables } from "evlog/hono";
import type { Context, MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { type ZodType, z } from "zod";
import { ENV } from "../env.server";
import { auth } from "../services";
import { staffGrantExpired } from "../services/core/roles";
import { requiredRole } from "../services/core/staff-access";
import {
	gateClosed,
	type StaffGate,
	staffGateFor,
} from "../services/two-step/policy";
import { csrfOriginsFor, requestOrigin } from "./csrf-origins";
import { forbidden, HttpError, unauthorized } from "./errors";
import { tagRoute } from "./route-meta";
import {
	isGameServerRoute,
	scopeAllows,
	skipsWebSession,
} from "./session-reads";
import { renewSession } from "./session-renewal";
import { markStaffAudited, staffAuditTrail } from "./staff-audit";
import { withShownRole } from "./staff-buttons";
import { closedGateError, confirmCritical } from "./staff-gate";

/* --------------------------------- types ---------------------------------- */

export type ProfileDoc = Profile & { _id: mongoose.Types.ObjectId };

export type AppVariables = EvlogVariables["Variables"] & {
	user: AuthUser | null;
	session: AuthSession | null;
	profile: ProfileDoc | null;
	/** The action may have happened: `idempotent()` stores this failure too. */
	keepAnswer?: boolean;
	/** This request passed the check of a critical action (lib/staff-gate.ts). */
	staffConfirmed?: boolean;
	/** Two-step standing of a staff account; null for players. */
	staffGate?: StaffGate | null;
	/** Refused by role: the account's real role is too low as well. */
	staffRoleTooLow?: boolean;
	/** Answered with a two-step refusal: the same request may come again. */
	twoStepRefused?: boolean;
};

/** Hono env for every router: `new Hono<AppEnv>()`. */
export interface AppEnv {
	Variables: AppVariables;
}

export type AppContext = Context<AppEnv>;

/* --------------------------------- errors --------------------------------- */

export {
	CONFLICT_RETRY_AFTER_SECONDS,
	DATABASE_RETRY_AFTER_SECONDS,
	isDatabaseUnavailable,
	isTransactionConflict,
	OUTCOME_UNKNOWN_RETRY_AFTER_SECONDS,
	onError,
	onNotFound,
} from "./error-response";
export {
	badRequest,
	conflict,
	DomainError,
	errorBody,
	forbidden,
	HttpError,
	notFound,
	tooManyRequests,
	unauthorized,
} from "./errors";

/* ------------------------------- validation ------------------------------- */

type Target = "json" | "query" | "param" | "form" | "header" | "cookie";

/**
 * zod validation middleware. Read the parsed value with `c.req.valid(target)`.
 * @example
 * routes.post("/x", requireUser, validate("json", z.object({ n: z.number() })), (c) => {
 *   const { n } = c.req.valid("json");
 * });
 */
export const validate = <T extends Target, S extends ZodType>(
	target: T,
	schema: S
) =>
	tagRoute(
		zValidator(target, schema, (result) => {
			if (!result.success) {
				throw new HttpError(
					400,
					"VALIDATION_ERROR",
					"Invalid input",
					z.flattenError(result.error as unknown as z.ZodError)
				);
			}
		}),
		{ kind: "validate", schema, target }
	);

/** 24-hex ObjectId string (use in params: `z.object({ id: objectId })`). */
export const objectId = z.string().regex(/^[a-f0-9]{24}$/i, "Invalid id");

/* ----------------------------- session / auth ----------------------------- */

/** Session scope of a web session minted from an in-game MOTD token (game API §9.5). */
export const MOTD_SCOPE = "game-motd";

/**
 * Hard lifetime of a scoped session counted from its creation (seconds; same
 * as `MOTD_SESSION_SECONDS` of the game API). Scoped sessions are never
 * refreshed: past this age they are revoked, whatever `expiresAt` says.
 */
export const MOTD_SESSION_MAX_SECONDS = 2 * 3600;

/** A scoped session older than `MOTD_SESSION_MAX_SECONDS`. */
export function motdSessionExpired(
	session: { createdAt?: Date | string | null },
	now = Date.now()
): boolean {
	const created = session.createdAt ? new Date(session.createdAt).getTime() : 0;
	return (
		!Number.isFinite(created) ||
		created + MOTD_SESSION_MAX_SECONDS * 1000 <= now
	);
}

/**
 * The user of a scoped session: the account itself with player rights only,
 * whatever its real role is (#1507). Nothing the session may call can change
 * that; staff work needs the normal Steam sign-in.
 */
export const withPlayerRights = <T extends { role?: string | null }>(
	user: T
): T => ({ ...user, role: "user" });

/** Revoke a scoped session that outlived its hard lifetime (best effort). */
async function revokeSession(token: string | undefined): Promise<void> {
	if (token) {
		await SessionModel.deleteOne({ token }).catch(() => undefined);
	}
}

/** `Authorization: Bearer gs_…` (game server token shape). */
const GAME_TOKEN_RE = /^Bearer gs_/;

/**
 * Only the user id and role go on the wide event: no name, email, session IP
 * or user agent (PII on every authenticated request).
 */
function identifyOnEvent(
	c: Context<AppEnv>,
	result: { session: AuthSession; user: AuthUser },
	scope: string | null
) {
	const log = c.get("log");
	if (!log) {
		return;
	}
	identifyUser(log, result, { fields: ["id"], session: false });
	log.set({
		user: {
			role: highestRole(result.user.role),
			...(scope === MOTD_SCOPE ? { scope } : {}),
		},
	});
}

export {
	isGameServerRoute,
	isSessionFreeRead,
	SESSION_FREE_READS,
	scopeAllows,
	scopeAllowsAuth,
} from "./session-reads";

/**
 * The user as this request may act. An expired staff grant loses every staff
 * power on the next request (also the inline `hasRole(user.role, …)` checks
 * behind requireUser), not at the next hourly sync: the check demotes
 * User.role at once. A staff session that has not passed two-step sign-in
 * (#484) is a player's session, here and in every `hasRole` check behind it.
 */
async function actingUser(
	c: Context<AppEnv>,
	signedIn: AuthUser,
	sessionId: string
): Promise<AuthUser> {
	const expired =
		hasRole(signedIn.role, "mod") &&
		(await staffGrantExpired(signedIn.steamId as string | null | undefined));
	const user = expired ? { ...signedIn, role: "user" } : signedIn;
	const gate = await staffGateFor(user, sessionId);
	c.set("staffGate", gate);
	return gate && gateClosed(gate) ? { ...user, role: "user" } : user;
}

/** Loads `user`, `session` and `profile` (or nulls) for every request. */
export const sessionMiddleware = createMiddleware<AppEnv>(async (c, next) => {
	c.set("user", null);
	c.set("session", null);
	c.set("profile", null);
	c.set("staffGate", null);
	if (skipsWebSession(c.req.method, c.req.path)) {
		return next();
	}
	// Read without Better Auth's sliding refresh first: a scoped MOTD session
	// must never be extended (§9.5). Ordinary sessions are renewed after the
	// handler (lib/session-renewal.ts).
	const result = await auth.api.getSession({
		headers: c.req.raw.headers,
		query: { disableRefresh: true },
	});
	let renewable: Date | string | null = null;
	if (result) {
		const scope = (result.session as { scope?: string | null }).scope ?? null;
		if (scope === MOTD_SCOPE) {
			if (motdSessionExpired(result.session)) {
				await revokeSession(result.session.token);
				return next();
			}
			// A scoped session never carries staff privileges.
			result.user = withPlayerRights(result.user);
			if (!scopeAllows(c.req.method, c.req.path)) {
				identifyOnEvent(c, result, scope);
				throw new HttpError(403, "SCOPE", "Sign in with Steam for full access");
			}
		}
		const { session } = result;
		renewable = scope === MOTD_SCOPE ? null : session.expiresAt;
		const user = await actingUser(c, result.user, session.id);
		identifyOnEvent(c, { session, user }, scope);
		c.set("user", user);
		c.set("session", session);
		// Large per-campaign progress is never needed per request; routes that
		// need it load it themselves.
		const profile = await ProfileModel.findOne({ userId: user.id })
			.select({ campaignProgress: 0 })
			.lean<ProfileDoc>();
		c.set("profile", profile ?? null);
	}
	const gate = c.get("staffGate");
	await withShownRole(gate && gateClosed(gate) ? gate.role : null, next);
	if (renewable) {
		await renewSession(c, renewable);
	}
});

/** 401 unless signed in. */
export const requireUser: MiddlewareHandler<AppEnv> = tagRoute(
	async (c, next) => {
		if (!c.get("user")) {
			throw unauthorized();
		}
		await next();
	},
	{ kind: "auth", role: "user" }
);

const staffGuard = (
	/** The lowest role that passes, asked on every request. */
	lowest: () => Role | Promise<Role>,
	meta: { feature?: StaffAccessKey; role: Role }
): MiddlewareHandler<AppEnv> =>
	markStaffAudited(
		tagRoute<MiddlewareHandler<AppEnv>>(
			async (c, next) => {
				const user = c.get("user");
				if (!user) {
					throw unauthorized();
				}
				const min = await lowest();
				if (!hasRole(user.role, min)) {
					const closed = closedGateError(c.get("staffGate") ?? null, min);
					c.set("staffRoleTooLow", !closed);
					throw closed ?? forbidden();
				}
				// The session middleware already demotes an expired grant
				// (cached 60 s); re-checked here for routes that need staff.
				if (
					hasRole(user.role, "mod") &&
					(await staffGrantExpired(user.steamId as string | null | undefined))
				) {
					throw forbidden("Your staff role has expired");
				}
				await confirmCritical(c);
				await staffAuditTrail(c, next);
			},
			{ kind: "auth", ...meta }
		)
	);

/**
 * 401 unless signed in, 403 unless `user.role` ≥ min (user < mod < admin < root).
 * Staff need their second step, and confirm critical actions with it
 * (`lib/staff-gate.ts`). Staff mutations are written to the staff log
 * (`lib/staff-audit.ts`).
 */
export const requireRole = (min: Role): MiddlewareHandler<AppEnv> =>
	staffGuard(() => min, { role: min });

/**
 * `requireRole` with the lowest role the owner chose for a staff feature on
 * /admin/staff/access (#498), the built-in one while nothing is saved. The API
 * reference shows the built-in role.
 */
export const requireAccess = (key: StaffAccessKey): MiddlewareHandler<AppEnv> =>
	staffGuard(() => requiredRole(key), {
		feature: key,
		role: STAFF_ACCESS[key].role,
	});

/** Non-null user (throws 401). Use inside handlers instead of `c.get("user")!`. */
export function currentUser(c: Context<AppEnv>): AuthUser {
	const user = c.get("user");
	if (!user) {
		throw unauthorized();
	}
	return user;
}

/** Non-null profile of the signed-in user (throws 401 / 404). */
export function currentProfile(c: Context<AppEnv>): ProfileDoc {
	currentUser(c);
	const profile = c.get("profile");
	if (!profile) {
		throw new HttpError(404, "PROFILE_NOT_FOUND", "Profile not found");
	}
	return profile;
}

/* ---------------------------------- csrf ---------------------------------- */

/**
 * Origins allowed to send cookie-authenticated mutations (and CORS): the same
 * list Better Auth trusts (`getTrustedOrigins` — web origins, `hype://`, and
 * Expo Go / Metro outside production only).
 */
export const trustedOrigins = new Set(getTrustedOrigins(ENV));

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
/** `POST /api/core/client-errors` (routes/core/client-errors.ts). */
export const CLIENT_ERRORS_PATH = "/api/core/client-errors";
/** One-click unsubscribe (RFC 8058): mail providers POST it with no origin. */
export const EMAIL_UNSUBSCRIBE_PATH = "/api/core/email/unsubscribe";
/** GitHub's webhook (routes/github.ts): no origin, signed body. */
export const GITHUB_WEBHOOK_PATH = "/api/github/webhook";
const ALLOWED_CONTENT_TYPES = ["application/json", "multipart/form-data"];
/** Routes that take one part of a big file as the body itself. */
const FILE_PART_PATHS = new Set<string>([
	GALLERY_VIDEO_PART_PATH,
	MAP_PARTS_PATH,
	SPONSORED_MAP_PARTS_PATH,
]);
const FILE_PART_TYPE = "application/octet-stream";

/** See `csrfOriginsFor`: web origins exact, our own native apps by scheme. */
const csrfOrigins = csrfOriginsFor(ENV);

/**
 * CSRF protection for state-changing requests (applied to /api/* except
 * /api/auth/*, which Better Auth protects itself):
 * - Origin (or Referer, or Better Auth's `expo-origin`) must be a trusted origin;
 * - a body content-type, when present, must be JSON or multipart, or plain
 *   bytes on the routes of `FILE_PART_PATHS`. No web form can send those.
 * Requests with no cookies that authenticate with `Authorization: Bearer`
 * (server-to-server, e.g. jobs) are exempt, and so are game server routes
 * (`isGameServerRoute`) carrying a game server token — nothing else under
 * `/api/game/v1` (the staff pages stay cookie + CSRF protected).
 */
export const csrf = createMiddleware<AppEnv>((c, next) => {
	if (SAFE_METHODS.has(c.req.method)) {
		return next();
	}
	const { headers } = c.req.raw;
	const authorization = headers.get("authorization") ?? "";
	if (!headers.has("cookie") && authorization.startsWith("Bearer ")) {
		return next();
	}
	// Game servers authenticate with their token only (cookies are never read
	// on these routes), so a stray cookie must not make them origin-checked.
	if (isGameServerRoute(c.req.path) && GAME_TOKEN_RE.test(authorization)) {
		return next();
	}
	// Crash reports are anonymous log lines (rate-limited, no state): a
	// cookie-less report needs no web origin — the extension popup
	// (chrome-extension://…) reports with credentials omitted.
	if (!headers.has("cookie") && c.req.path === CLIENT_ERRORS_PATH) {
		return next();
	}
	// One-click unsubscribe: a mail provider posts a form body with no
	// cookie; the signed token in the URL is the only credential read.
	if (!headers.has("cookie") && c.req.path === EMAIL_UNSUBSCRIBE_PATH) {
		return next();
	}
	// GitHub's webhook: no cookie is read; the HMAC of the body in
	// X-Hub-Signature-256 is the only credential (checked by the route).
	if (!headers.has("cookie") && c.req.path === GITHUB_WEBHOOK_PATH) {
		return next();
	}
	const origin =
		requestOrigin(headers.get("origin")) ??
		requestOrigin(headers.get("referer")) ??
		requestOrigin(headers.get("expo-origin"));
	if (!(origin && csrfOrigins.has(origin))) {
		throw new HttpError(403, "CSRF", "Untrusted origin");
	}
	const contentType = headers.get("content-type")?.toLowerCase();
	const filePart =
		contentType === FILE_PART_TYPE && FILE_PART_PATHS.has(c.req.path);
	if (
		contentType &&
		!filePart &&
		!ALLOWED_CONTENT_TYPES.some((t) => contentType.startsWith(t))
	) {
		throw new HttpError(415, "UNSUPPORTED_MEDIA_TYPE", "Use application/json");
	}
	return next();
});

/* ------------------------------- rate limit ------------------------------- */

export {
	CLIENT_IP_FORWARD_HEADER,
	getClientIp,
	memoryRateLimits,
	publicReadLimit,
	type RateLimitOptions,
	rateLimit,
} from "./rate-limit";

/* --------------------------------- caching -------------------------------- */

export { cacheFor, noStoreByDefault } from "./cache-control";

/* --------------------------------- misc ----------------------------------- */

/** Constant-time string comparison (for shared secrets). */
export function safeEqual(a: string, b: string): boolean {
	const ab = Buffer.from(a);
	const bb = Buffer.from(b);
	return ab.length === bb.length && timingSafeEqual(ab, bb);
}
