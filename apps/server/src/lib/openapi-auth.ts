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

/** The OpenID Connect addresses of Login with Titan answer in OAuth's own shape. */
const oauthError = {
	content: {
		"application/json": {
			schema: {
				properties: {
					error: { type: "string" },
					error_description: { type: "string" },
				},
				required: ["error"],
				type: "object",
			},
		},
	},
	description: "OAuth error (`{ error, error_description }`)",
};

const oauthQuery = (name: string, required: boolean, description: string) => ({
	description,
	in: "query",
	name,
	required,
	schema: { type: "string" },
});

const TAGS = ["auth"];

/** Paths merged into /api/openapi.json (operationIds prefixed `auth_`). */
export const AUTH_OPENAPI_PATHS: Record<string, Record<string, unknown>> = {
	"/api/auth/.well-known/openid-configuration": {
		get: {
			description:
				"What an OpenID Connect library needs to know about Login with Titan: its addresses, scopes and keys.",
			operationId: "auth_openidConfiguration",
			responses: {
				200: {
					content: {
						"application/json": {
							schema: {
								properties: {
									authorization_endpoint: { type: "string" },
									issuer: { type: "string" },
									jwks_uri: { type: "string" },
									token_endpoint: { type: "string" },
									userinfo_endpoint: { type: "string" },
								},
								required: [
									"authorization_endpoint",
									"issuer",
									"jwks_uri",
									"token_endpoint",
									"userinfo_endpoint",
								],
								type: "object",
							},
						},
					},
					description: "Discovery document",
				},
				default: oauthError,
			},
			summary: "Login with Titan: discovery document",
			tags: TAGS,
		},
	},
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
	"/api/auth/launcher/web": {
		get: {
			description:
				"Titan Launcher's webview: uses up a code from `/launcher/web-code`, sets the launcher's own session cookie and redirects to `next` (a path on this site; anything else goes to `/`). A missing, used or expired code, or a request with `Sec-Fetch-Site` other than `none`, redirects signed out.",
			operationId: "auth_launcherWebSignIn",
			parameters: [
				{
					in: "query",
					name: "code",
					required: false,
					schema: { type: "string" },
				},
				{
					in: "query",
					name: "next",
					required: false,
					schema: { type: "string" },
				},
			],
			responses: {
				302: {
					description: "Redirect to `next`",
					headers: { Location: { schema: { type: "string" } } },
				},
				default: authError,
			},
			summary: "Sign the launcher's titan.tf pages in",
			tags: TAGS,
		},
	},
	"/api/auth/launcher/web-code": {
		post: {
			description:
				"Titan Launcher: a one-time code (60 s) for its own session, which its webview trades at `/launcher/web` for the session cookie. Only with `Origin: titan-desktop://auth` (else 403 `LAUNCHER_ONLY`); not for in-game (MOTD) sessions.",
			operationId: "auth_launcherWebCode",
			responses: {
				200: {
					content: {
						"application/json": {
							schema: {
								properties: {
									code: { type: "string" },
									expiresAt: { format: "date-time", type: "string" },
								},
								required: ["code", "expiresAt"],
								type: "object",
							},
						},
					},
					description: "One-time code",
				},
				default: authError,
			},
			security: [{ session: [] }],
			summary: "Code for the launcher's titan.tf pages",
			tags: TAGS,
		},
	},
	"/api/auth/oauth2/authorize": {
		get: {
			description:
				"Login with Titan, step 1: send the player here. They agree on titan.tf and come back to `redirect_uri` with `code` and `state`, or with `error`. PKCE with S256 is required. An unknown client or a redirect address that is not registered gets an error page on titan.tf.",
			operationId: "auth_oauthAuthorize",
			parameters: [
				oauthQuery("client_id", true, "The client ID of your app"),
				oauthQuery(
					"redirect_uri",
					true,
					"A redirect address of your app, character for character"
				),
				oauthQuery("response_type", true, "Always `code`"),
				oauthQuery("scope", true, "`openid`, or `openid profile`"),
				oauthQuery("state", false, "Comes back unchanged"),
				oauthQuery(
					"code_challenge",
					true,
					"SHA-256 of the verifier, base64url (PKCE)"
				),
				oauthQuery("code_challenge_method", true, "Always `S256`"),
			],
			responses: {
				302: {
					description: "Redirect to Titan's own page or to `redirect_uri`",
					headers: { Location: { schema: { type: "string" } } },
				},
				default: oauthError,
			},
			summary: "Login with Titan: ask the player",
			tags: TAGS,
		},
	},
	"/api/auth/oauth2/token": {
		post: {
			description:
				"Login with Titan, step 2: your server swaps the code for a token. Send the client ID and secret as HTTP Basic; in the body they are refused. A code works once and for 5 minutes, a token for 1 hour, and there are no refresh tokens. With `grant_type=client_credentials` your app gets a token of its own for `/api/v1`.",
			operationId: "auth_oauthToken",
			requestBody: {
				content: {
					"application/x-www-form-urlencoded": {
						schema: {
							properties: {
								code: { type: "string" },
								code_verifier: { type: "string" },
								grant_type: {
									enum: ["authorization_code", "client_credentials"],
									type: "string",
								},
								redirect_uri: { type: "string" },
							},
							required: ["grant_type"],
							type: "object",
						},
					},
				},
				required: true,
			},
			responses: {
				200: {
					content: {
						"application/json": {
							schema: {
								properties: {
									access_token: { type: "string" },
									expires_in: { type: "integer" },
									id_token: {
										description: "Only for a player's sign-in",
										type: "string",
									},
									scope: { type: "string" },
									token_type: { type: "string" },
								},
								required: ["access_token", "expires_in", "token_type"],
								type: "object",
							},
						},
					},
					description: "The token",
				},
				default: oauthError,
			},
			security: [{ appClient: [] }],
			summary: "Login with Titan: swap the code for a token",
			tags: TAGS,
		},
	},
	"/api/auth/oauth2/userinfo": {
		get: {
			description:
				"Login with Titan, step 3: who signed in. Send the player's token as `Authorization: Bearer`. The name and picture need the scope `profile`.",
			operationId: "auth_oauthUserinfo",
			responses: {
				200: {
					content: {
						"application/json": {
							schema: {
								properties: {
									family_name: { type: "string" },
									given_name: { type: "string" },
									name: { type: "string" },
									picture: { type: "string" },
									steam_id: { type: "string" },
									sub: { type: "string" },
								},
								required: ["steam_id", "sub"],
								type: "object",
							},
						},
					},
					description: "The player",
				},
				default: oauthError,
			},
			security: [{ player: [] }],
			summary: "Login with Titan: who signed in",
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
				"Titan Launcher: redeem the one-time code with its PKCE verifier. Same body as `/steam/exchange`; answers with `Set-Cookie`.",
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
				"Redirects to Steam OpenID. Custom-scheme callbacks (`hype://auth`, `titan-desktop://auth`) and the portable launcher's loopback callback (`http://127.0.0.1:<port>/auth`, port 1024-65535) require `codeChallenge` + `codeChallengeMethod=S256` (else 400 `CODE_CHALLENGE_REQUIRED`).",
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
