import { CLIENT_IP_HEADER, nativeReturnProtocols } from "@hype/auth";
import { NATIVE_CONFIRM_CSP } from "@hype/auth/plugins/steam-confirm-page";
import { IDEMPOTENCY_HEADER, IDEMPOTENT_REPLAY_HEADER } from "@hype/contracts";
import {
	CLIENT_HEADER,
	type ClientVersionsResponse,
	MIN_CLIENT_VERSIONS,
} from "@hype/contracts/client";
import {
	PAGE_BACKGROUND_LIMITS,
	PAGE_BACKGROUND_PATH,
} from "@hype/contracts/page-background";
import {
	GALLERY_SUBMISSION_LIMITS,
	GALLERY_SUBMISSIONS_PATH,
} from "@hype/contracts/gallery-submissions";
import { REQUEST_ID_HEADER } from "@hype/contracts/request-id";
import { TF2_HUD_COMPILE_PATH, TF2_HUD_LIMITS } from "@hype/contracts/tf2-hud";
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
import { type DeployEnv, productionConfigErrors } from "./lib/deploy-config";
import { healthRoutes } from "./lib/health";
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
import { REDACT_CONFIG, requestEvents } from "./lib/logging";
import { httpMetrics, metricsRoute } from "./lib/metrics-routes";
import {
	API_INFO,
	apiDocsHtml,
	generateOpenApi,
	SCALAR_SCRIPT,
} from "./lib/openapi";
import { keepPageCsp } from "./lib/page-csp";
import { recordEconomy } from "./lib/request-log";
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
	["/api/social/patches", 1024 * 1024],
	["/api/servers/game", 1024 * 1024],
	["/api/game", 1024 * 1024],
];
/**
 * File uploads: a limit of their own for exactly one path each (also quoted
 * in api/index.mdx). The Item Designer's sound is a WAV of at most 1.5 MiB in a
 * multipart form; the HUD builder's compile takes a layout and up to four
 * font files (1920 KiB together); the page background is one picture of at
 * most 1.5 MiB. Every other route keeps its limit above.
 */
export const UPLOAD_BODY_LIMITS: [path: string, bytes: number][] = [
	[AUDIO_UPLOAD_PATH, AUDIO_UPLOAD_BODY_LIMIT],
	[TF2_HUD_COMPILE_PATH, TF2_HUD_LIMITS.bodyBytes],
	[PAGE_BACKGROUND_PATH, PAGE_BACKGROUND_LIMITS.bodyBytes],
	[GALLERY_SUBMISSIONS_PATH, GALLERY_SUBMISSION_LIMITS.bodyBytes],
];
/**
 * Bun-level backstop (index.ts `maxRequestBodySize`): 2 MiB, or the largest
 * upload route's own limit when that is more (the per-path limits above
 * still apply to every other route).
 */
export const MAX_REQUEST_BODY_BYTES = Math.max(
	2 * 1024 * 1024,
	...UPLOAD_BODY_LIMITS.map(([, bytes]) => bytes)
);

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
const EMAIL_PICTURE_PATH = "/api/core/email/hat/";

/** Build the Hono app (no side effects besides logger init). */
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
	// The birthday email's picture is embedded by mail apps and webmail on
	// their own origins, so it alone may be loaded cross-origin.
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
		if (c.req.path.startsWith(EMAIL_PICTURE_PATH)) {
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
		// Scoped (in-game MOTD) sessions may not link accounts or change anything,
		// and are never refreshed (hard 2 h lifetime from creation, §9.5).
		if (c.req.header("cookie")) {
			const result = await auth.api.getSession({
				headers: c.req.raw.headers,
				query: { disableRefresh: true },
			});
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
					// Answered here without Better Auth's sliding refresh.
					return c.json(result);
				}
			}
			if (scope === MOTD_SCOPE && !scopeAllowsAuth(c.req.path)) {
				return c.json(
					errorBody("SCOPE", "Sign in with Steam for full access"),
					403
				);
			}
		}
		const headers = new Headers(c.req.raw.headers);
		headers.set(CLIENT_IP_HEADER, getClientIp(c));
		return auth.handler(new Request(c.req.raw, { headers }));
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
			!isGameServerRoute(c.req.path) &&
			PUBLIC_CACHE_RE.test(c.res.headers.get("Cache-Control") ?? "")
		) {
			await weakEtag(c, afterHandler);
		}
	});
	app.use("/api/*", sessionMiddleware);
	app.use("/api/*", csrf);
	// 16+: a signed-in player who has not confirmed their age reaches only the
	// confirmation itself (`lib/age-gate.ts`). Game servers act for players
	// through their own routes and keep working.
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

	// Machine-readable API description + reference page (generated from routes).
	let spec: ReturnType<typeof generateOpenApi> | null = null;
	app.get("/api/openapi.json", (c) => {
		spec ??= generateOpenApi(app, API_INFO);
		cacheFor(c, 300);
		return c.json(spec);
	});
	app.get("/api/docs", (c) => {
		cacheFor(c, 300);
		return c.html(apiDocsHtml("/api/openapi.json"));
	});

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
