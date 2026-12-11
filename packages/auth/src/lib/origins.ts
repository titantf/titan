/**
 * Single source of the origins the API trusts with cookies: Better Auth
 * (callbackURL / redirect checks), the server's CSRF guard and CORS, and the
 * Polar success deep-link allow-list all derive from here.
 */
export interface OriginEnv {
	BETTER_AUTH_URL: string;
	CORS_ORIGIN: string;
	/** `production` drops the Expo Go / Metro dev origins. */
	NODE_ENV?: string | undefined;
	/** Extra comma-separated trusted origins. */
	TRUSTED_ORIGINS?: string | undefined;
}

/**
 * The native app's own scheme (always trusted). Steam sign-in to `hype://auth`
 * must use the PKCE code exchange (POST /api/auth/steam/exchange); no session
 * is ever placed in a custom-scheme redirect.
 */
export const NATIVE_APP_ORIGIN = "hype://";

/**
 * Titan Desktop (Tauri) sign-in callback, pinned to its `auth` host. The Steam
 * plugin hands it a one-time PKCE code (never the session cookie), exchanged at
 * /api/auth/steam/desktop/exchange.
 */
export const DESKTOP_APP_ORIGIN = "titan-desktop://auth";

/**
 * Expo Go (`exp://`) and the Metro dev server. Any Expo Go project can claim
 * `exp://` links, so trusting them in production would let a crafted
 * callbackURL start a native sign-in on another project's behalf.
 */
export const DEV_NATIVE_ORIGINS = ["exp://", "http://localhost:8081"] as const;

const splitList = (value: string | undefined) =>
	(value ?? "")
		.split(",")
		.map((s) => s.trim())
		.filter(Boolean);

export const isProductionEnv = (env: Pick<OriginEnv, "NODE_ENV">): boolean =>
	(env.NODE_ENV ?? process.env.NODE_ENV) === "production";

/**
 * All origins allowed to call the API with cookies. With `includeNative`
 * (default) this adds `hype://` and, outside production only, Expo Go/Metro.
 */
export function getTrustedOrigins(
	env: OriginEnv,
	{ includeNative = true }: { includeNative?: boolean } = {}
): string[] {
	const web = [
		env.CORS_ORIGIN,
		new URL(env.BETTER_AUTH_URL).origin,
		...splitList(env.TRUSTED_ORIGINS),
	];
	const native = includeNative
		? [
				NATIVE_APP_ORIGIN,
				DESKTOP_APP_ORIGIN,
				...(isProductionEnv(env) ? [] : DEV_NATIVE_ORIGINS),
			]
		: [];
	return [...new Set([...web, ...native])];
}

/** URL protocols a native deep-link redirect (e.g. Polar success) may use. */
export function nativeReturnProtocols(env: Pick<OriginEnv, "NODE_ENV">) {
	return new Set(isProductionEnv(env) ? ["hype:"] : ["hype:", "exp:"]);
}
