/**
 * Login with Titan (#539): titan.tf as the sign-in of other sites. OAuth 2.1
 * and OpenID Connect, authorization code flow with PKCE (S256), on Better
 * Auth's `oauthProvider` and `jwt` plugins.
 *
 * Better Auth owns the protocol: exact redirect match, PKCE, codes used once,
 * hashed secrets and tokens, the signed request the consent page sends back.
 * This file fixes the choices and adds what only titan knows (`loginGrant`:
 * bans, removed apps, revoked consents). Apps and consents are managed by
 * /api/oauth-apps (apps/server/src/services/oauth-apps), never by the plugin's
 * own HTTP routes (lib/blocked-paths.ts).
 */

import { oauthProvider } from "@better-auth/oauth-provider";
import type { BetterAuthPlugin } from "better-auth";
import {
	APIError,
	createAuthMiddleware,
	getSessionFromCtx,
} from "better-auth/api";
import { jwt } from "better-auth/plugins/jwt";

/** What a site can ask a player for. No email: a Titan account has none to give. */
export const LOGIN_SCOPES = ["openid", "profile"] as const;
/** What an app's own token (client credentials, no player) can read: /api/v1. */
export const API_SCOPE = "api:read";

/** Shown-once values start with these; the stored hash is of the part after. */
export const CLIENT_SECRET_PREFIX = "titan_secret_";
export const ACCESS_TOKEN_PREFIX = "titan_token_";

/** Pages of the web app (apps/web/src/app). */
export const LOGIN_RESUME_PATH = "/connect/login";
export const CONSENT_PATH = "/connect/authorize";
/** For a request with no address to go back to (`?error=`). */
export const CONNECT_ERROR_PATH = "/connect/error";

export const CODE_LIFETIME_SECONDS = 5 * 60;
export const ACCESS_TOKEN_LIFETIME_SECONDS = 60 * 60;

export interface LoginGrant {
	clientId: string;
	userId: string;
}

export interface LoginWithTitanOptions {
	/**
	 * May this app still learn who this player is? False when the player or the
	 * app's owner is banned, the app is gone or off, or the player took the
	 * consent back. Asked when a code is exchanged and on every userinfo read.
	 */
	loginGrant: (grant: LoginGrant) => Promise<boolean>;
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

const AUTHORIZE_PATH = "/oauth2/authorize";
const CONSENT_API_PATH = "/oauth2/consent";
const TOKEN_PATH = "/oauth2/token";
const GUARDED_PATHS = new Set([AUTHORIZE_PATH, CONSENT_API_PATH, TOKEN_PATH]);

/**
 * The prompts a request may ask for, and what the discovery document offers
 * (apps/server/src/lib/openid-discovery.ts). The others need a page or a fresh
 * sign-in titan.tf does not have.
 */
export const SUPPORTED_PROMPTS: readonly string[] = ["none", "consent"];

const refuse = (description: string) =>
	new APIError("BAD_REQUEST", {
		error: "invalid_request",
		error_description: description,
		message: description,
	});

type Fields = Record<string, unknown>;
const fieldsOf = (value: unknown): Fields =>
	value && typeof value === "object" ? (value as Fields) : {};

/** Userinfo claims that belong to the `profile` scope. */
const PROFILE_CLAIMS = ["name", "picture", "given_name", "family_name"];

/** The `claims` of a request: JSON text, or an object in a JSON body. */
function claimsOf(value: unknown): Fields {
	if (typeof value !== "string") {
		return fieldsOf(value);
	}
	try {
		return fieldsOf(JSON.parse(value));
	} catch {
		// The provider answers a text it can't read with an error of its own.
		return {};
	}
}

/**
 * The consent page and the list of connected apps go by the scopes. Without a
 * scope the provider takes all of the app's, `profile` among them.
 */
function namesProfileWithoutScope({ claims, scope }: Fields): boolean {
	if (scope === undefined || String(scope).split(" ").includes("profile")) {
		return false;
	}
	const asked = fieldsOf(claimsOf(claims).userinfo);
	return PROFILE_CLAIMS.some((name) => name in asked);
}

/** Exported for tests: what a request may not ask for, or null. */
export function refusedParameter(input: Fields): string | null {
	// With `resource` the plugin hands out a JWT access token, which nobody can
	// take back before it expires. Only stored tokens are given out.
	if (input.resource !== undefined) {
		return "The resource parameter is not supported.";
	}
	// titan.tf signs in with Steam and has no way to ask for it again, so
	// asking for a fresh sign-in would only loop.
	if (input.max_age !== undefined) {
		return "The max_age parameter is not supported.";
	}
	if (namesProfileWithoutScope(input)) {
		return "Ask for the profile scope to read the name and avatar.";
	}
	const prompts = typeof input.prompt === "string" ? input.prompt : "";
	return prompts
		.split(" ")
		.some((prompt) => prompt !== "" && !SUPPORTED_PROMPTS.includes(prompt))
		? "Only prompt=none and prompt=consent are supported."
		: null;
}

/** Our own refusals, before the provider sees the request. */
const loginWithTitanGuard = () =>
	({
		hooks: {
			before: [
				{
					handler: createAuthMiddleware(async (ctx) => {
						const problem =
							refusedParameter(fieldsOf(ctx.query)) ??
							refusedParameter(fieldsOf(ctx.body));
						if (problem) {
							throw refuse(problem);
						}
						if (ctx.path === TOKEN_PATH) {
							return;
						}
						const session = await getSessionFromCtx(ctx);
						const { impersonatedBy } = fieldsOf(session?.session);
						if (impersonatedBy) {
							throw new APIError("FORBIDDEN", {
								error: "access_denied",
								message:
									"You are viewing the site as another player. Stop that first to sign in to other sites.",
							});
						}
					}),
					matcher: (ctx) => GUARDED_PATHS.has(ctx.path ?? ""),
				},
			],
		},
		id: "login-with-titan-guard",
	}) satisfies BetterAuthPlugin;

const steamIdOf = (user: Fields) =>
	typeof user.steamId === "string" ? { steam_id: user.steamId } : {};

const clientIdOf = (value: unknown): string => {
	const { client_id: clientId } = fieldsOf(value);
	return typeof clientId === "string" ? clientId : "";
};

export const loginWithTitan = ({ loginGrant }: LoginWithTitanOptions) => [
	loginWithTitanGuard(),
	jwt({
		// Signs ID tokens only. RS256: the one every OpenID Connect client reads.
		disableSettingJwtHeader: true,
		jwks: { keyPairConfig: { alg: "RS256" } },
	}),
	oauthProvider({
		accessTokenExpiresIn: ACCESS_TOKEN_LIFETIME_SECONDS,
		advertisedMetadata: {
			// Also the claims a request may name one by one: never an email.
			claims_supported: [
				"sub",
				"name",
				"picture",
				"given_name",
				"family_name",
				"steam_id",
			],
			token_endpoint_auth_methods_supported: ["client_secret_basic"],
		},
		allowDynamicClientRegistration: false,
		// http only for a developer's own machine.
		allowInsecureRedirectUri: (url) => LOOPBACK_HOSTS.has(url.hostname),
		allowUnauthenticatedClientRegistration: false,
		// Only our routes manage apps, straight on the database.
		clientPrivileges: () => false,
		codeExpiresIn: CODE_LIFETIME_SECONDS,
		consentPage: CONSENT_PATH,
		customIdTokenClaims: ({ user }) => steamIdOf(user),
		// Runs after the code is spent and before a token exists.
		customTokenResponseFields: async ({
			grantType,
			user,
			verificationValue,
		}) => {
			if (grantType !== "authorization_code") {
				return {};
			}
			const clientId = clientIdOf(verificationValue?.query);
			if (!(user && (await loginGrant({ clientId, userId: user.id })))) {
				throw new APIError("BAD_REQUEST", {
					error: "invalid_grant",
					error_description: "This player can't sign in to this app.",
				});
			}
			return {};
		},
		customUserInfoClaims: async ({ jwt: token, user }) => {
			const clientId = clientIdOf(token);
			if (!(await loginGrant({ clientId, userId: user.id }))) {
				throw new APIError("UNAUTHORIZED", {
					error: "invalid_token",
					error_description: "This player no longer shares with this app.",
				});
			}
			return steamIdOf(user);
		},
		// No refresh tokens: a site keeps its own session after the sign-in.
		grantTypes: ["authorization_code", "client_credentials"],
		loginPage: LOGIN_RESUME_PATH,
		m2mAccessTokenExpiresIn: ACCESS_TOKEN_LIFETIME_SECONDS,
		prefix: {
			clientSecret: CLIENT_SECRET_PREFIX,
			opaqueAccessToken: ACCESS_TOKEN_PREFIX,
		},
		// Per IP. A site's own server makes these calls for all its players.
		rateLimit: {
			token: { max: 120, window: 60 },
			userinfo: { max: 120, window: 60 },
		},
		scopes: [...LOGIN_SCOPES, API_SCOPE],
		storeClientSecret: "hashed",
		storeTokens: "hashed",
	}),
];
