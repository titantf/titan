/**
 * Route metadata registry for OpenAPI generation. Middleware created by
 * `validate()`, `requireUser`, `requireRole()`, `idempotent()` and
 * `describe()` is registered here by function identity; the generator walks
 * `app.routes` and looks each handler up. No route needs rewriting.
 */
import type { StaffAccessKey } from "@hype/contracts/staff-access";
import type { MiddlewareHandler } from "hono";
import type { ZodType } from "zod";

export type ValidationTarget =
	| "json"
	| "query"
	| "param"
	| "form"
	| "header"
	| "cookie";

/** A documented error answer of a route (`{ error: { code } }`). */
export interface RouteError {
	code: string;
	description?: string;
	status: number;
}

export interface RouteDescription {
	/**
	 * Content type of the success body when it is not JSON (RSS
	 * `application/rss+xml`, HTML landing pages). Default `application/json`.
	 */
	contentType?: string;
	deprecated?: boolean;
	description?: string;
	/** Domain error codes the route answers with (emitted as 4xx/5xx responses). */
	errors?: RouteError[];
	/**
	 * Query fields of a route that reads its query itself instead of through
	 * `validate("query")` (documentation only).
	 */
	query?: ZodType;
	/**
	 * JSON request body of a route that reads its body itself instead of
	 * through `validate("json")` (documentation only).
	 */
	request?: ZodType;
	/** Optional zod schema of the 2xx JSON body (documentation only). */
	response?: ZodType;
	/** Status of the success response (default 200). */
	status?: number;
	summary?: string;
	tags?: string[];
}

/**
 * OpenAPI security schemes (`./openapi-security.ts` describes each one):
 * `session` (Better Auth cookie), `bearer` (a machine token: jobs secret, CI /
 * Discord / RSS tokens, trade bot), `gameServer` (a game server's API token,
 * `routes/game/auth.ts`), `app` (a registered app's own token, /api/v1),
 * `partner` (a partner server's signed request) or `github` (GitHub's webhook
 * signature).
 */
export type SecurityScheme =
	| "app"
	| "bearer"
	| "gameServer"
	| "github"
	| "partner"
	| "session";

/** Never empty: an empty `security` list tells a reader "no sign-in needed". */
export type SecuritySchemes = [SecurityScheme, ...SecurityScheme[]];

export type RouteMeta =
	| { kind: "validate"; schema: ZodType; target: ValidationTarget }
	| {
			kind: "auth";
			/** Set by `requireAccess`: the owner can change `role` (#498). */
			feature?: StaffAccessKey;
			role: string;
			/** Accepted schemes (any one suffices). Default `["session"]`. */
			schemes?: SecuritySchemes;
	  }
	| { kind: "idempotent"; required: boolean }
	| { kind: "describe"; description: RouteDescription }
	/** `requireFlag()`: a flag that is off by default keeps its routes out of the docs. */
	| { kind: "flag"; listed: boolean };

// biome-ignore lint/complexity/noBannedTypes: keyed by any middleware function identity
const registry = new WeakMap<Function, RouteMeta>();

export function tagRoute<T extends MiddlewareHandler>(
	handler: T,
	meta: RouteMeta
): T {
	registry.set(handler, meta);
	return handler;
}

// biome-ignore lint/complexity/noBannedTypes: keyed by any middleware function identity
export const routeMetaOf = (handler: Function): RouteMeta | undefined =>
	registry.get(handler);

/**
 * Document a route for `/api/openapi.json` (no runtime effect).
 * @example
 * routes.get("/me", describe({ summary: "Current user", tags: ["core"] }), requireUser, handler)
 */
export const describe = (description: RouteDescription): MiddlewareHandler =>
	tagRoute(
		async (_c, next) => {
			await next();
		},
		{ description, kind: "describe" }
	);

/**
 * Document the auth of a route whose check lives in its handler or in an
 * inline middleware (no runtime effect).
 * @example
 * routes.get("/feed.rss", documentAuth({ role: "mod", schemes: ["session", "bearer"] }), handler)
 */
export const documentAuth = (auth: {
	role: string;
	schemes?: SecuritySchemes;
}): MiddlewareHandler =>
	tagRoute(
		async (_c, next) => {
			await next();
		},
		{ kind: "auth", ...auth }
	);
