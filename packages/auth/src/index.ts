import { expo } from "@better-auth/expo";
import type { Database } from "@hype/db";
import { recordTitan3Activity } from "@hype/db/lib/member-numbers";
import { polar, portal, webhooks } from "@polar-sh/better-auth";
import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { admin } from "better-auth/plugins/admin";
import { withoutOAuthTokens } from "./lib/oauth-tokens";
import { getTrustedOrigins, isProductionEnv } from "./lib/origins";
import { createPolarClient } from "./lib/payments";
import {
	onCustomerStateChanged,
	onOrderPaid,
	onOrderRefunded,
	onSubscriptionActive,
	onSubscriptionCanceled,
	onSubscriptionRevoked,
	onSubscriptionUpdated,
} from "./lib/polar-hooks";
import { polarSignature } from "./lib/polar-signature";
import { onSteamSignIn as prepareSteamUser } from "./lib/profile";
import { ac, roles } from "./lib/roles";
import { type FirstSignInHook, steamSignInHandler } from "./lib/sign-in";
import { type EmailLinkOptions, emailLink } from "./plugins/email-link";
import { launcherWeb } from "./plugins/launcher-web";
import { nativeRedirectGuard, steam } from "./plugins/steam";

export interface AuthConfig {
	BETTER_AUTH_SECRET: string;
	BETTER_AUTH_URL: string;
	CORS_ORIGIN: string;
	DISCORD_CLIENT_ID?: string | undefined;
	DISCORD_CLIENT_SECRET?: string | undefined;
	GITHUB_CLIENT_ID?: string | undefined;
	GITHUB_CLIENT_SECRET?: string | undefined;
	/** `production` disables the Expo Go / Metro dev origins. */
	NODE_ENV?: string | undefined;
	POLAR_ACCESS_TOKEN?: string | undefined;
	POLAR_PRODUCT_EXP_PACK?: string | undefined;
	POLAR_PRODUCT_GIFTCARD?: string | undefined;
	POLAR_PRODUCT_TITAN_PLUS?: string | undefined;
	POLAR_SERVER?: string | undefined;
	POLAR_SUCCESS_URL: string;
	POLAR_WEBHOOK_SECRET?: string | undefined;
	STEAM_API_KEY?: string | undefined;
	/** Extra comma-separated trusted origins. */
	TRUSTED_ORIGINS?: string | undefined;
}

/** Polar product slugs (checkouts are created by `POST /api/commerce/checkout`). */
export const POLAR_PRODUCT_SLUGS = [
	"titan-plus",
	"giftcard",
	"exp-pack",
] as const;
export type PolarProductSlug = (typeof POLAR_PRODUCT_SLUGS)[number];

/**
 * Request header carrying the client IP the API server resolved (it always
 * overwrites any client-sent value before calling the auth handler). Better
 * Auth reads only this header for rate limits and session IPs, so the
 * spoofable X-Forwarded-For chain is never interpreted twice.
 */
export const CLIENT_IP_HEADER = "x-hype-client-ip";

/**
 * Better Auth endpoints browsers must not reach directly. Server code still
 * calls them through `auth.api.*` (no `ctx.request`), where the app's own
 * routes enforce the role hierarchy (`assertCanModerate`, root-only staff).
 * - `/admin/*`: the admin plugin only checks permission statements, not rank
 *   (an admin could make themselves root, a mod could ban root).
 * - `/update-user`: name/avatar come from Steam (`/api/core/settings`).
 * - `/delete-user`, `/change-email`, `/set-password`…: no such flows exist.
 */
const BLOCKED_HTTP_PATHS = [
	"/admin/",
	"/update-user",
	"/delete-user",
	"/change-email",
	"/change-password",
	"/set-password",
	"/revoke-other-sessions",
	// @better-auth/expo's OAuth bounce: redirects to any https URL and plants
	// an attacker-chosen OAuth state cookie. Unused (the native app signs in
	// with Steam PKCE), so it is an open redirect from our origin only.
	"/expo-authorization-proxy",
	// Discord and GitHub are linked to a Steam account (/link-social), never
	// used to sign in: Steam (/sign-in/steam) is the only way in.
	"/sign-in/social",
];

/** Exported for tests. */
export const isBlockedAuthPath = (
	path: string,
	body?: unknown
): "not-found" | "forbidden" | null => {
	if (BLOCKED_HTTP_PATHS.some((p) => path === p || path.startsWith(p))) {
		return "not-found";
	}
	// Steam is the account; it can never be unlinked. Discord and GitHub are
	// unlinked through DELETE /api/core/settings/connections/:provider, which
	// also refreshes the in-game tag, so Better Auth's own route stays closed.
	if (path === "/unlink-account") {
		return (body as { providerId?: unknown } | undefined)?.providerId ===
			"steam"
			? "forbidden"
			: "not-found";
	}
	return null;
};

/** Lifetime of the server-side OAuth state row in Better Auth (10 minutes). */
export const OAUTH_STATE_MAX_AGE_SECONDS = 600;

/** Providers a player can link to their Steam account (never to sign in). */
export const LINKED_PROVIDERS = ["discord", "github"] as const;
export type LinkedProvider = (typeof LINKED_PROVIDERS)[number];

/** Which linked providers this server has OAuth keys for. */
export const linkedProvidersEnabled = (
	env: Pick<
		AuthConfig,
		| "DISCORD_CLIENT_ID"
		| "DISCORD_CLIENT_SECRET"
		| "GITHUB_CLIENT_ID"
		| "GITHUB_CLIENT_SECRET"
	>
): Record<LinkedProvider, boolean> => ({
	discord: Boolean(env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET),
	github: Boolean(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET),
});

/**
 * The public handle of the linked account, kept on the account row
 * (`account.username`) for the profile chip: the GitHub login, the Discord
 * username. Read from the profile the provider already returned, so linking
 * costs no extra request.
 */
const handleOf = (value: unknown): { handle?: string } =>
	typeof value === "string" && value.length > 0 && value.length <= 64
		? { handle: value }
		: {};
const accountHandle = (_tokens: unknown, userInfo: object) => {
	// `userInfo` carries what mapProfileToUser added.
	const { handle } = userInfo as { handle?: unknown };
	return typeof handle === "string" ? { username: handle } : null;
};

/** Link-only social providers, each only when its keys are set. */
function linkedSocialProviders(env: AuthConfig) {
	const enabled = linkedProvidersEnabled(env);
	const linkOnly = {
		// Linking only: never create a user, never sign in with it.
		disableImplicitSignUp: true,
		disableSignUp: true,
		getAccountFields: accountHandle,
	} as const;
	return {
		...(enabled.discord
			? {
					discord: {
						...linkOnly,
						clientId: env.DISCORD_CLIENT_ID as string,
						clientSecret: env.DISCORD_CLIENT_SECRET as string,
						mapProfileToUser: (profile: { username?: unknown }) =>
							handleOf(profile.username),
					},
				}
			: {}),
		...(enabled.github
			? {
					github: {
						...linkOnly,
						clientId: env.GITHUB_CLIENT_ID as string,
						clientSecret: env.GITHUB_CLIENT_SECRET as string,
						// Public profile only: no email, no repositories.
						disableDefaultScope: true,
						mapProfileToUser: (profile: { login?: unknown }) =>
							handleOf(profile.login),
						scope: ["read:user"],
					},
				}
			: {}),
	};
}

/**
 * Where Better Auth's own log lines go (the API server forwards them to evlog
 * as structured events). Default: Better Auth's console logger.
 */
export interface AuthLogger {
	log: (
		level: "debug" | "info" | "warn" | "error",
		message: string,
		...args: unknown[]
	) => void;
}

export function createAuth(
	env: AuthConfig,
	database: Database,
	desktopOrigins: readonly string[] = [],
	{
		emailLink: emailLinkOptions,
		logger,
		onAccountLinked,
		onFirstSignIn,
	}: {
		/** Sign in with a one-time link to the confirmed email (#208). */
		emailLink?: EmailLinkOptions;
		logger?: AuthLogger;
		/**
		 * Runs after a Discord or GitHub account is linked (the API server's
		 * Contributor check). Failures are logged, never thrown: the link
		 * stands either way.
		 */
		onAccountLinked?: (account: {
			providerId: LinkedProvider;
			userId: string;
		}) => Promise<void>;
		/**
		 * Runs once per player, on the Steam sign-in that created their login
		 * (the API server's welcome notification). Failures are logged, never
		 * thrown: sign-in does not depend on it.
		 */
		onFirstSignIn?: FirstSignInHook;
	} = {}
) {
	const secure = env.BETTER_AUTH_URL.startsWith("https://");
	const onSteamSignIn = steamSignInHandler({
		// Profile first, then any active ban of the SteamID copied onto the user.
		ensureProfile: prepareSteamUser,
		logError: (message, error) =>
			logger
				? logger.log("error", message, error)
				: console.error(message, error),
		onFirstSignIn,
	});

	const isProduction = isProductionEnv(env);

	const logError = (message: string, error: unknown) =>
		logger
			? logger.log("error", message, error)
			: console.error(message, error);

	return betterAuth({
		account: {
			accountLinking: {
				// Steam users have a synthetic email, so a linked email never matches.
				allowDifferentEmails: true,
				enabled: true,
				trustedProviders: ["steam", ...LINKED_PROVIDERS],
				updateUserInfoOnLink: false,
			},
			additionalFields: {
				// Public handle of a linked account (GitHub login, Discord username).
				username: { required: false, type: "string" },
			},
		},
		advanced: {
			cookiePrefix: "hype",
			cookies: {
				// The browser half of a Discord/GitHub link's OAuth state. Better
				// Auth gives it 5 minutes but keeps the server half 10, so a player
				// who signs in to Discord or answers a 2FA prompt before
				// authorizing came back to `state_mismatch` (#786). Same 10 minutes
				// on both halves; the cookie still binds the link to this browser.
				state: { attributes: { maxAge: OAUTH_STATE_MAX_AGE_SECONDS } },
			},
			// Explicit, so the origin/CSRF check also runs under NODE_ENV=test
			// (Better Auth skips it in tests by default) and the suites exercise
			// what production does (auth-origin.test.ts).
			disableOriginCheck: false,
			ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
			defaultCookieAttributes: {
				httpOnly: true,
				sameSite: "lax",
				secure,
			},
			useSecureCookies: secure,
		},
		appName: "Hype",
		...(logger ? { logger: { level: "info" as const, log: logger.log } } : {}),
		baseURL: env.BETTER_AUTH_URL,
		database: mongodbAdapter(database),
		// Steam is the only way to create an account.
		emailAndPassword: { enabled: false },
		hooks: {
			before: createAuthMiddleware((ctx) => {
				// Only HTTP calls carry `ctx.request`; `auth.api.*` from the server does not.
				if (!ctx.request) {
					return Promise.resolve();
				}
				const blocked = isBlockedAuthPath(ctx.path, ctx.body);
				if (blocked === "not-found") {
					throw new APIError("NOT_FOUND");
				}
				if (blocked === "forbidden") {
					throw new APIError("FORBIDDEN", {
						message: "Steam can't be unlinked",
					});
				}
				return Promise.resolve();
			}),
		},
		plugins: [
			steam({
				apiKey: env.STEAM_API_KEY,
				// The web sign-in page shows `?error=`; "/" shows nothing.
				defaultErrorCallbackURL: "/login",
				onSignIn: onSteamSignIn,
			}),
			admin({
				ac,
				adminRoles: ["admin", "root"],
				defaultRole: "user",
				roles,
			}),
			// Before `polar`, which checks the signature.
			polarSignature(env.POLAR_WEBHOOK_SECRET),
			polar({
				client: createPolarClient(env),
				// Steam users have no real email; billing creates customers at checkout.
				createCustomerOnSignUp: false,
				// No `checkout()`: it forwards client-chosen products, discounts,
				// trials, metadata and redirect URLs to Polar. The API server
				// creates checkouts itself (POST /api/commerce/checkout).
				use: [
					// The portal's back link leads to the site's billing page.
					portal({ returnUrl: new URL("/billing", env.CORS_ORIGIN).href }),
					webhooks({
						onCustomerStateChanged,
						onOrderPaid,
						onOrderRefunded,
						onSubscriptionActive,
						onSubscriptionCanceled,
						onSubscriptionRevoked,
						onSubscriptionUpdated,
						// Unset secret → random value so no forged payload can ever verify.
						secret:
							env.POLAR_WEBHOOK_SECRET ||
							crypto.getRandomValues(new Uint8Array(32)).join(""),
					}),
				],
			}),
			expo(),
			// The launcher's titan.tf pages, signed in with its session (#1136).
			launcherWeb(),
			...(emailLinkOptions ? [emailLink(emailLinkOptions)] : []),
			// Last: strips any `?cookie=` session hand-off from custom-scheme redirects.
			nativeRedirectGuard(),
		],
		rateLimit: {
			customRules: {
				"/launcher/web": { max: 30, window: 60 },
				"/launcher/web-code": { max: 30, window: 60 },
				"/sign-in/steam": { max: 10, window: 60 },
				"/steam/callback": { max: 20, window: 60 },
				"/steam/desktop/exchange": { max: 10, window: 60 },
				"/steam/exchange": { max: 10, window: 60 },
				"/steam/sign-in": { max: 10, window: 60 },
			},
			enabled: isProduction,
			max: 100,
			// Shared across instances (collection `rateLimit`).
			storage: "database",
			window: 60,
		},
		secret: env.BETTER_AUTH_SECRET,
		// Discord and GitHub, linking only, each when its keys are set.
		socialProviders: linkedSocialProviders(env),
		// Web origins + hype:// + titan-desktop://auth (+ Expo Go / Metro outside production only).
		trustedOrigins: [...getTrustedOrigins(env), ...desktopOrigins],
		databaseHooks: {
			account: {
				create: {
					// Nothing reads a provider token after the link: none is stored.
					before: (account) =>
						Promise.resolve({ data: withoutOAuthTokens(account, true) }),
					after: async (account) => {
						const providerId = LINKED_PROVIDERS.find(
							(id) => id === account.providerId
						);
						if (!(providerId && onAccountLinked)) {
							return;
						}
						try {
							await onAccountLinked({
								providerId,
								userId: String(account.userId),
							});
						} catch (error) {
							logError("onAccountLinked failed", error);
						}
					},
				},
				update: {
					before: (account) =>
						Promise.resolve({ data: withoutOAuthTokens(account, false) }),
				},
			},
			session: {
				create: {
					// A sign-in on the site, in the launcher or in game: the
					// player's first Titan 3 activity and number (#967). The
					// core-member-numbers job numbers a player this misses. Staff
					// viewing as a player (impersonation) is not their activity.
					after: async (session) => {
						if ((session as { impersonatedBy?: unknown }).impersonatedBy) {
							return;
						}
						try {
							await recordTitan3Activity(
								String(session.userId),
								session.createdAt
							);
						} catch (error) {
							logError("recordTitan3Activity failed", error);
						}
					},
				},
				update: {
					/**
					 * A scoped (`game-motd`) session is never extended by Better Auth's
					 * sliding refresh (game API §9.5): keep its original expiry.
					 */
					before: (data, ctx) => {
						const current = (
							ctx?.context as
								| {
										session?: {
											session?: { expiresAt?: Date; scope?: string | null };
										} | null;
								  }
								| undefined
						)?.session?.session;
						if (
							current?.scope === "game-motd" &&
							current.expiresAt &&
							"expiresAt" in data
						) {
							return Promise.resolve({
								data: { ...data, expiresAt: current.expiresAt },
							});
						}
						return Promise.resolve();
					},
				},
			},
		},
		session: {
			additionalFields: {
				/**
				 * Restricted session kind. `"game-motd"`: minted from an in-game MOTD
				 * token (game API §9.5) — read-only allow-list, role forced to `user`.
				 */
				scope: { input: false, required: false, type: "string" },
			},
		},
		user: {
			additionalFields: {
				// Age answers (contracts/age.ts), written only by POST /api/core/age.
				adultConfirmedAt: { input: false, required: false, type: "date" },
				ageBracket: { input: false, required: false, type: "string" },
				ageConfirmedAt: { input: false, required: false, type: "date" },
				steamId: { input: false, required: false, type: "string" },
			},
		},
	});
}

export type Auth = ReturnType<typeof createAuth>;
export type Session = Auth["$Infer"]["Session"];
export type AuthUser = Session["user"];
export type AuthSession = Session["session"];

export {
	DEV_NATIVE_ORIGINS,
	getTrustedOrigins,
	isProductionEnv,
	NATIVE_APP_ORIGIN,
	nativeReturnProtocols,
	type OriginEnv,
} from "./lib/origins";
export {
	ADMIN_ROLE_PATTERN,
	adminRoleQuery,
	hasRole,
	highestRole,
	outranks,
	ROLES,
	type Role,
	STAFF_ROLE_PATTERN,
	staffRoleQuery,
} from "./lib/roles";
