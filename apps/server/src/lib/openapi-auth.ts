// Documentation-only OpenAPI fragment for the Better Auth endpoints the apps
// call (`/api/auth/*` is served by Better Auth's own handler, outside the Hono
// route table). Better Auth answers errors as a flat `{ code, message }`, not
// the API's `{ error: { … } }` envelope — clients accept both (native
// `exchangeCode`, desktop `api::check`).

const BETTER_AUTH_ERROR = {
	properties: {
		code: { type: "string" },
		message: { type: "string" },
	},
	required: ["code", "message"],
	type: "object",
} as const;

const authError = {
	content: { "application/json": { schema: BETTER_AUTH_ERROR } },
	description: "Better Auth error (`{ code, message }`)",
};

const user = {
	properties: {
		id: { type: "string" },
		image: { type: ["string", "null"] },
		name: { type: "string" },
		steamId: { type: ["string", "null"] },
	},
	required: ["id", "image", "name", "steamId"],
	type: "object",
} as const;

const exchangeBody = {
	content: {
		"application/json": {
			schema: {
				properties: {
					code: { type: "string" },
					codeVerifier: {
						description: "43–128 chars of [A-Za-z0-9._~-] (PKCE, S256)",
						type: "string",
					},
				},
				required: ["code", "codeVerifier"],
				type: "object",
			},
		},
	},
	required: true,
};

const exchangeResponse = {
	properties: {
		cookieName: { type: "string" },
		expiresAt: { format: "date-time", type: "string" },
		setCookie: { type: "string" },
		token: { type: "string" },
		user,
	},
	required: ["cookieName", "expiresAt", "setCookie", "token", "user"],
	type: "object",
} as const;

const TAGS = ["auth"];

/** Paths merged into /api/openapi.json (operationIds prefixed `auth_`). */
export const AUTH_OPENAPI_PATHS: Record<string, Record<string, unknown>> = {
	"/api/auth/get-session": {
		get: {
			operationId: "auth_getSession",
			responses: {
				200: {
					content: {
						"application/json": {
							schema: {
								description: "`null` when signed out",
								type: ["object", "null"],
							},
						},
					},
					description: "Current session and user",
				},
				default: authError,
			},
			security: [{ session: [] }],
			summary: "Current session (Better Auth)",
			tags: TAGS,
		},
	},
	"/api/auth/sign-out": {
		post: {
			operationId: "auth_signOut",
			responses: {
				200: {
					content: {
						"application/json": {
							schema: {
								properties: { success: { type: "boolean" } },
								type: "object",
							},
						},
					},
					description: "Session revoked",
				},
				default: authError,
			},
			security: [{ session: [] }],
			summary: "Sign out (revokes the session)",
			tags: TAGS,
		},
	},
	"/api/auth/steam/desktop/exchange": {
		post: {
			description:
				"Titan Desktop: redeem the one-time code with its PKCE verifier. Same body as `/steam/exchange`; answers with `Set-Cookie`.",
			operationId: "auth_steamDesktopExchange",
			requestBody: exchangeBody,
			responses: {
				200: {
					content: { "application/json": { schema: exchangeResponse } },
					description: "Session created",
				},
				default: authError,
			},
			summary: "Exchange a Steam sign-in code (desktop)",
			tags: TAGS,
		},
	},
	"/api/auth/steam/exchange": {
		post: {
			description:
				"Native app: redeem the one-time code with its PKCE verifier. The session is returned in the body (no `Set-Cookie`, `no-store`). A wrong verifier burns the code.",
			operationId: "auth_steamExchange",
			requestBody: exchangeBody,
			responses: {
				200: {
					content: { "application/json": { schema: exchangeResponse } },
					description: "Session created",
				},
				default: authError,
			},
			summary: "Exchange a Steam sign-in code (native)",
			tags: TAGS,
		},
	},
	"/api/auth/steam/sign-in": {
		get: {
			description:
				"Redirects to Steam OpenID. Custom-scheme callbacks (`hype://auth`, `titan-desktop://auth`) require `codeChallenge` + `codeChallengeMethod=S256` (else 400 `CODE_CHALLENGE_REQUIRED`).",
			operationId: "auth_steamSignIn",
			parameters: [
				{
					in: "query",
					name: "callbackURL",
					required: false,
					schema: { type: "string" },
				},
				{
					in: "query",
					name: "codeChallenge",
					required: false,
					schema: { type: "string" },
				},
				{
					in: "query",
					name: "codeChallengeMethod",
					required: false,
					schema: { enum: ["S256"], type: "string" },
				},
			],
			responses: {
				302: {
					description: "Redirect to Steam",
					headers: { Location: { schema: { type: "string" } } },
				},
				default: authError,
			},
			summary: "Start Steam sign-in",
			tags: TAGS,
		},
	},
};
