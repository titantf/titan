import { CLIENT_IP_HEADER, nativeReturnProtocols } from "@hype/auth";
import { NATIVE_CONFIRM_CSP } from "@hype/auth/plugins/steam-confirm-page";
import { IDEMPOTENCY_HEADER, IDEMPOTENT_REPLAY_HEADER } from "@hype/contracts";
import {
	CLIENT_HEADER,
	type ClientVersionsResponse,
	MIN_CLIENT_VERSIONS,
} from "@hype/contracts/client";
import {
	GALLERY_SUBMISSION_LIMITS,
	GALLERY_SUBMISSIONS_PATH,
} from "@hype/contracts/gallery-submissions";
import {
	GALLERY_VIDEO_FINISH_PATH,
	GALLERY_VIDEO_LIMITS,
	GALLERY_VIDEO_PART_PATH,
} from "@hype/contracts/gallery-videos";
import {
	MEDIA_UPLOAD_LIMITS,
	MEDIA_UPLOADS_PATH,
} from "@hype/contracts/media-uploads";
import {
	PAGE_BACKGROUND_LIMITS,
	PAGE_BACKGROUND_PATH,
} from "@hype/contracts/page-background";
import {
	PLUGIN_UPLOAD_BODY_BYTES,
	PLUGIN_UPLOADS_PATH,
} from "@hype/contracts/plugin-upload-paths";
import { REQUEST_ID_HEADER } from "@hype/contracts/request-id";
import { SPONSORED_MAP_PARTS_PATH } from "@hype/contracts/sponsored-map-uploads";
import { SPONSORED_PLUGIN_UPLOAD_PATH } from "@hype/contracts/sponsored-plugin-uploads";
import { MAP_PART_BYTES, MAP_PARTS_PATH } from "@hype/contracts/staff-map-adds";
import {
	MISSION_UPLOAD_BODY_BYTES,
	MISSION_UPLOADS_PATH,
} from "@hype/contracts/staff-mission-uploads";
import { TF2_HUD_COMPILE_PATH, TF2_HUD_LIMITS } from "@hype/contracts/tf2-hud";
import {
	TF2_DATA_LIMITS,
	TF2_DATA_PUBLISH_PATH,
} from "@hype/contracts/tf2-items/data-api";
import {
	AUDIO_UPLOAD_BODY_LIMIT,
	AUDIO_UPLOAD_PATH,
} from "@hype/contracts/workshop-designer";
import { SessionModel } from "@hype/db";
import { setWalletObserver } from "@hype/db/lib/wallet";
import { initLogger } from "evlog";
import { Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { etag } from "hono/etag";
import { secureHeaders } from "hono/secure-headers";

import { ENV } from "./env.server";
import { ageGate } from "./lib/age-gate";
import { withRetryAfter } from "./lib/auth-rate-limit";
import {
	banAllowsAuth,
	banGate,
	banLockoutOf,
	bannedError,
} from "./lib/ban-gate";
import { connectErrorPage } from "./lib/connect-error";
import { type DeployEnv, productionConfigErrors } from "./lib/deploy-config";
import { healthRoutes } from "./lib/health";
import { hostUploadLimit, isHostUpload } from "./lib/host-upload-limit";
import {
	type AppEnv,
	cacheFor,
	csrf,
	errorBody,
	getClientIp,
	isGameServerRoute,
	MOTD_SCOPE,
	motdSessionExpired,
	noStoreByDefault,
	onError,
	onNotFound,
	scopeAllowsAuth,
	sessionMiddleware,
	trustedOrigins,
} from "./lib/http";
import { inGameSessionView } from "./lib/in-game/session";
import { reportLinkFailure } from "./lib/link-failure";
import { withLinkResume } from "./lib/link-resume";
import { REDACT_CONFIG, requestEvents } from "./lib/logging";
import { httpMetrics, metricsRoute } from "./lib/metrics-routes";
import { SCALAR_SCRIPT } from "./lib/openapi";
import { apiDescriptionRoutes } from "./lib/openapi-routes";
import { honestDiscovery } from "./lib/openid-discovery";
import { plainUserinfo } from "./lib/openid-userinfo";
import { keepPageCsp } from "./lib/page-csp";
import { readDeadline } from "./lib/read-deadline";
import { recordEconomy } from "./lib/request-log";
import { listStaffRoutesOf } from "./lib/staff-routes";
import { steamLimitPage } from "./lib/steam-sign-in-limit";
import { createLogDrain, type LogDrain } from "./lib/telemetry";
import { apiRoutes } from "./routes";
import { reportDiscordBotConfig } from "./routes/discord";
import { auth } from "./services";
import { titleHolders } from "./services/titles/holders";

const NATIVE_APP_URL = "hype://";
/** Better Auth's Steam callback: answers a native sign-in with an HTML page. */
const STEAM_CALLBACK_PATH = "/api/auth/steam/callback";
/** `Cache-Control` of a response a shared cache or browser may reuse. */
const PUBLIC_CACHE_RE = /(?:^|,)\s*public\s*(?:,|$)/i;
/** Deep-link schemes `/polar/success` may redirect to (Expo Go only in dev). */
const allowedNativeProtocols = nativeReturnProtocols(ENV);

/** Default JSON body limit; raise per path prefix below when a route needs it. */
export const DEFAULT_BODY_LIMIT = 256 * 1024;
/** Raised body limits by path prefix (quoted in the docs, api/index.mdx). */
export const BODY_LIMITS: [prefix: string, bytes: number][] = [
	["/api/social/blog", 1024 * 1024],
	["/api/servers/game", 1024 * 1024],
	["/api/game", 1024 * 1024],
	["/api/tf2-data/pictures", 1024 * 1024],
	["/api/tradebot/bot/stock", 1024 * 1024],
];
/**
 * File uploads: a limit of their own for exactly one path each (also quoted
 * in api/index.mdx). The Item Designer's sound is a WAV of at most 1.5 MiB in a
 * multipart form; the HUD builder's compile takes a layout and up to four
 * font files (1920 KiB together); the page background is one picture of at
 * most 1.5 MiB; a picture upload (/api/media/uploads) is one file of at most
 * 8 MiB, and so is a screenshot for the We Are Titan wall
 * (/api/gallery/submissions). A video for that wall comes in parts of 5 MiB
 * (its /videos/part), then its still and form (its /videos/finish). The TF2 item data (/api/tf2-data/publish) is
 * fourteen JSON files zipped together, at most 8 MiB. A map file of staff
 * comes in parts of 8 MiB (/api/servers/admin/map-uploads/part), and so does
 * one of a sponsor (/api/servers/sponsored/map-part). A plugin set staff
 * upload (/api/servers/admin/plugin-uploads and its check) is at most 8 MiB of
 * files, and so is a plugin of a sponsor with its source
 * (/api/servers/sponsored/plugin-upload); a mission file for the game servers
 * (JSON), 512 KiB. Every other route keeps its limit above.
 */
export const UPLOAD_BODY_LIMITS: [path: string, bytes: number][] = [
	[AUDIO_UPLOAD_PATH, AUDIO_UPLOAD_BODY_LIMIT],
	[TF2_HUD_COMPILE_PATH, TF2_HUD_LIMITS.bodyBytes],
	[PAGE_BACKGROUND_PATH, PAGE_BACKGROUND_LIMITS.bodyBytes],
	[MEDIA_UPLOADS_PATH, MEDIA_UPLOAD_LIMITS.bodyBytes],
	[GALLERY_SUBMISSIONS_PATH, GALLERY_SUBMISSION_LIMITS.bodyBytes],
	[GALLERY_VIDEO_PART_PATH, GALLERY_VIDEO_LIMITS.partBytes],
	[GALLERY_VIDEO_FINISH_PATH, GALLERY_VIDEO_LIMITS.finishBodyBytes],
	[TF2_DATA_PUBLISH_PATH, TF2_DATA_LIMITS.bodyBytes],
	[MAP_PARTS_PATH, MAP_PART_BYTES],
	[SPONSORED_MAP_PARTS_PATH, MAP_PART_BYTES],
	[PLUGIN_UPLOADS_PATH, PLUGIN_UPLOAD_BODY_BYTES],
	[`${PLUGIN_UPLOADS_PATH}/check`, PLUGIN_UPLOAD_BODY_BYTES],
	[SPONSORED_PLUGIN_UPLOAD_PATH, PLUGIN_UPLOAD_BODY_BYTES],
	[MISSION_UPLOADS_PATH, MISSION_UPLOAD_BODY_BYTES],
];
/**
 * Bun-level backstop (index.ts `maxRequestBodySize`): above the largest
 * upload limit, which still applies per path.
 */
export const MAX_REQUEST_BODY_BYTES = 9 * 1024 * 1024;

/**
 * Refuse to boot a deployment that looks like production (https auth URL)
 * but runs with dev behaviour (Expo Go trusted, raw 500 messages, FS logs),
 * or a production server without an explicit client-IP rule.
 */
export function assertProductionConfig(env: DeployEnv) {
	const errors = productionConfigErrors(env);
	if (errors.length > 0) {
		throw new Error(errors.join("\n"));
	}
}

const limitedBodies = new Map(
	[
		...UPLOAD_BODY_LIMITS,
		...BODY_LIMITS,
		["", DEFAULT_BODY_LIMIT] as [string, number],
	].map(([prefix, bytes]) => [
		prefix,
		bodyLimit({
			maxSize: bytes,
			onError: (c) =>
				c.json(errorBody("PAYLOAD_TOO_LARGE", "Request body too large"), 413),
		}),
	])
);

/** Per-path upload limit, else the per-prefix body limit (default 256 KiB). */
const bodyLimits: MiddlewareHandler<AppEnv> = (c, next) => {
	if (isHostUpload(c.req.path)) {
		return hostUploadLimit(c, next);
	}
	const prefix =
		UPLOAD_BODY_LIMITS.find(([path]) => c.req.path === path)?.[0] ??
		BODY_LIMITS.find(([p]) => c.req.path.startsWith(p))?.[0] ??
		"";
	const limiter = limitedBodies.get(prefix);
	return limiter ? limiter(c, next) : next();
};

let logDrain: LogDrain | undefined;

/** Flush buffered log events (shutdown). */
export const flushLogDrain = async () => {
	await logDrain?.flush?.();
};

/** Where the birthday email's picture is served (routes/core/email-hat.ts). */
const EMAIL_PICTURE_PATHS = [
	"/api/core/email/hat/",
	"/api/core/email/titan-hat/",
] as const;
/** Class portrait avatars (#434): shown by the launcher, the app and other sites. */
const AVATAR_PORTRAIT_PATH = "/api/core/avatar/class/";

/** Build the Hono app (no side effects besides logger init). */
/**
 * Why a signed-in session may not use this auth route, or null: a ban locks
 * the account out of linking and every other auth action but signing in or
 * out (#835, lib/ban-gate.ts); an in-game MOTD session may not link or change anything.
 */
async function authRefusal(
	path: string,
	user: Parameters<typeof banLockoutOf>[0],
	scope: string | null | undefined
): Promise<{ code: string; message: string } | null> {
	if (!banAllowsAuth(path) && (await banLockoutOf(user))) {
		return bannedError();
	}
	if (scope === MOTD_SCOPE && !scopeAllowsAuth(path)) {
		return { code: "SCOPE", message: "Sign in with Steam for full access" };
	}
	return null;
}

export function createApp() {
	assertProductionConfig(ENV);
	logDrain ??= createLogDrain(ENV);
	initLogger({
		// One drain for request wide events and standalone events (jobs,
		// game, alerts): OTLP when configured (lib/telemetry.ts).
		drain: logDrain,
		env: { service: "hype-server" },
		// Redaction everywhere except local development (evlog's default is
		// off in development only); see lib/logging.ts.
		redact: ENV.NODE_ENV === "development" ? false : REDACT_CONFIG,
		// Tests drive the app in-process; keep their output readable.
		silent: ENV.NODE_ENV === "test",
	});
	// A malformed DISCORD_BOT_API_TOKEN_SHA256 entry leaves the bot off: say so at boot.
	reportDiscordBotConfig();

	// Balance changes made by a request go on its wide event (`economy`).
	setWalletObserver(recordEconomy);

	const app = new Hono<AppEnv>();

	// Probes and the Prometheus scrape first: no wide event, no session lookup.
	healthRoutes(app);
	metricsRoute(app);
	app.use("/api/*", httpMetrics);

	// The user is identified on the wide event by `sessionMiddleware`, which
	// resolves the session once per request (no second getSession here).
	// Events go to the global drain set by initLogger above.
	app.use(requestEvents({}));

	// The one HTML page the API serves besides the docs is the native sign-in
	// confirmation (Steam callback): it keeps its own, equally strict policy.
	const apiHeaders = keepPageCsp<AppEnv>(
		secureHeaders({
			contentSecurityPolicy: {
				defaultSrc: ["'none'"],
				frameAncestors: ["'none'"],
			},
			crossOriginResourcePolicy: "same-site",
		}),
		{ csp: NATIVE_CONFIRM_CSP, path: STEAM_CALLBACK_PATH }
	);
	const docsHeaders = secureHeaders({
		contentSecurityPolicy: {
			connectSrc: ["'self'"],
			defaultSrc: ["'self'"],
			fontSrc: [
				"'self'",
				"https://cdn.jsdelivr.net",
				"https://fonts.scalar.com",
			],
			frameAncestors: ["'none'"],
			imgSrc: ["'self'", "data:", "https:"],
			scriptSrc: ["'self'", SCALAR_SCRIPT.src],
			styleSrc: ["'self'", "'unsafe-inline'", "https://cdn.jsdelivr.net"],
		},
		crossOriginEmbedderPolicy: false,
		crossOriginResourcePolicy: "same-site",
	});
	// The birthday emails' pictures (the player's and Titan's) are embedded by
	// mail apps and webmail on their own origins, and a class portrait is an
	// avatar like a Steam one, so these alone may be loaded cross-origin.
	const emailPictureHeaders = secureHeaders({
		contentSecurityPolicy: {
			defaultSrc: ["'none'"],
			frameAncestors: ["'none'"],
		},
		crossOriginResourcePolicy: "cross-origin",
	});
	app.use("*", (c, next) => {
		if (c.req.path === "/api/docs") {
			return docsHeaders(c, next);
		}
		if (
			EMAIL_PICTURE_PATHS.some((path) => c.req.path.startsWith(path)) ||
			c.req.path.startsWith(AVATAR_PORTRAIT_PATH)
		) {
			return emailPictureHeaders(c, next);
		}
		return apiHeaders(c, next);
	});
	app.use(
		"/*",
		cors({
			allowHeaders: [
				"Content-Type",
				"Authorization",
				"Cache-Control",
				"Last-Event-ID",
				IDEMPOTENCY_HEADER,
				CLIENT_HEADER,
				REQUEST_ID_HEADER,
			],
			allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
			credentials: true,
			exposeHeaders: [
				"ETag",
				"Retry-After",
				"X-RateLimit-Limit",
				"X-RateLimit-Remaining",
				IDEMPOTENT_REPLAY_HEADER,
				REQUEST_ID_HEADER,
			],
			maxAge: 600,
			origin: (origin) => (trustedOrigins.has(origin) ? origin : null),
		})
	);
	app.use("/api/*", bodyLimits);

	// The admin plugin's own HTTP routes skip the app's role hierarchy; the
	// server calls them via auth.api.* only (also blocked by a before-hook).
	app.all("/api/auth/admin/*", (c) =>
		c.json(errorBody("NOT_FOUND", "Not found"), 404)
	);
	// @better-auth/expo's OAuth proxy is an open redirect (any https URL) that
	// also sets an attacker-chosen state cookie; nothing uses it (the native
	// app signs in with Steam PKCE). Also blocked by `isBlockedAuthPath`.
	app.all("/api/auth/expo-authorization-proxy", (c) =>
		c.json(errorBody("NOT_FOUND", "Not found"), 404)
	);
	// Better Auth (Steam OpenID, Discord linking, Polar) — has its own CSRF/origin
	// checks. It reads the client IP only from CLIENT_IP_HEADER, which is always
	// overwritten here with the IP resolved from the trusted proxy chain.
	app.on(["POST", "GET"], "/api/auth/*", async (c) => {
		let userId: string | undefined;
		// Scoped (in-game MOTD) sessions may not link accounts or change anything,
		// and are never refreshed (hard 2 h lifetime from creation, §9.5).
		if (c.req.header("cookie")) {
			const result = await auth.api.getSession({
				headers: c.req.raw.headers,
				query: { disableRefresh: true },
			});
			userId = result?.user.id;
			const scope = (result?.session as { scope?: string | null } | undefined)
				?.scope;
			if (scope === MOTD_SCOPE && result) {
				if (motdSessionExpired(result.session)) {
					await SessionModel.deleteOne({ token: result.session.token }).catch(
						() => undefined
					);
					return c.json(null);
				}
				if (c.req.path === "/api/auth/get-session") {
					// Answered here without Better Auth's sliding refresh, and never
					// with the staff role of the account (#1507) or its secrets.
					return c.json(inGameSessionView(result));
				}
			}
			const refusal = await authRefusal(c.req.path, result?.user, scope);
			if (refusal) {
				return c.json(errorBody(refusal.code, refusal.message), 403);
			}
		}
		// A Discord/GitHub link approved in another browser (Titan Desktop opens
		// Discord in the player's browser; Discord's phone app hands it to the
		// default one): finish it when the same player is signed in there (#786).
		const response = await withLinkResume(
			c.req.raw,
			userId,
			auth,
			(request) => {
				const headers = new Headers(request.headers);
				headers.set(CLIENT_IP_HEADER, getClientIp(c));
				return auth.handler(new Request(request, { headers }));
			}
		);
		// A failed Discord/GitHub link only shows up as `?error=` on the
		// redirect back to the site; log its code so it can be traced (#786).
		reportLinkFailure(c.req.path, response, userId);
		return steamLimitPage(
			c.req.raw,
			connectErrorPage(
				c.req.raw,
				withRetryAfter(
					await plainUserinfo(
						c.req.raw,
						await honestDiscovery(c.req.raw, response)
					)
				)
			)
		);
	});

	app.use("/api/*", noStoreByDefault);
	// Generic weak ETags, only for responses the handler marked public
	// (`cacheFor`): no client revalidates a `no-store` body, so hashing it is
	// pure overhead. Never on game server routes: the game snapshot sets its
	// own ETag only when complete (never for NOT_PRESENT stubs).
	const weakEtag = etag({ weak: true });
	const afterHandler = async () => undefined;
	app.use("/api/*", async (c, next) => {
		await next();
		if (
			c.res.status < 400 &&
			!isGameServerRoute(c.req.path) &&
			PUBLIC_CACHE_RE.test(c.res.headers.get("Cache-Control") ?? "")
		) {
			await weakEtag(c, afterHandler);
		}
	});
	// A read answers in time, also with a slow or missing database.
	app.use("/api/*", readDeadline());
	app.use("/api/*", sessionMiddleware);
	app.use("/api/*", csrf);
	// 16+: a signed-in player who has not confirmed their age reaches only the
	// confirmation itself (`lib/age-gate.ts`). Game servers act for players
	// through their own routes and keep working.
	// A ban locks the account out of everything but its ban screen and the
	// appeal (`lib/ban-gate.ts`, #835); before the age gate so a banned
	// account always sees the ban.
	app.use("/api/*", (c, next) =>
		isGameServerRoute(c.req.path) ? next() : banGate(c, next)
	);
	app.use("/api/*", (c, next) =>
		isGameServerRoute(c.req.path) ? next() : ageGate(c, next)
	);
	// Who holds a title right now (the chip beside names): one small cached
	// read, kept fresh here so every player reference can read it in memory.
	// Game server routes load it themselves where they need it.
	app.use("/api/*", (c, next) =>
		isGameServerRoute(c.req.path) ? next() : titleHolders(c, next)
	);
	app.route("/api", apiRoutes);
	// /admin/staff/access shows the guards of these routes (#498).
	listStaffRoutesOf(app);

	// Machine-readable API description + reference page (generated from routes).
	apiDescriptionRoutes(app);

	// Minimum supported native/extension builds (see @hype/contracts/client).
	app.get("/api/client-versions", (c) => {
		cacheFor(c, 300);
		return c.json<ClientVersionsResponse>({
			minimum: { ...MIN_CLIENT_VERSIONS },
		});
	});

	// Polar checkout success → native app deep link.
	app.get("/polar/success", (c) => {
		const returnUrl = c.req.query("returnUrl") || NATIVE_APP_URL;
		let redirectUrl: URL;
		try {
			redirectUrl = new URL(returnUrl);
		} catch {
			return c.text("Invalid return URL", 400);
		}
		if (!allowedNativeProtocols.has(redirectUrl.protocol)) {
			return c.text("Invalid return URL", 400);
		}
		return c.redirect(redirectUrl.toString(), 302);
	});

	app.get("/", (c) => c.text("OK"));

	app.notFound(onNotFound);
	app.onError(onError);
	return app;
}

export type App = ReturnType<typeof createApp>;
