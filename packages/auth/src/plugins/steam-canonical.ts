// The Steam sign-in start must run on BETTER_AUTH_URL's hostname (#458).
// The state cookie is host-only and Steam returns to BETTER_AUTH_URL, so a
// sign-in started on another hostname serving the same site (hype.titan.tf
// next to titan.tf) always ended in steam_state_mismatch.
import type { GenericEndpointContext } from "@better-auth/core";

/** Path of the browser sign-in entry point (plugins/steam.ts). */
export const SIGN_IN_PATH = "/steam/sign-in";

const FORWARDED_HOST_SPLIT_RE = /\s*,\s*/u;

/**
 * The sign-in URL on BETTER_AUTH_URL's hostname when this request reached us
 * through another one, else null. Only the proxy-set X-Forwarded-Host counts
 * (the web app's /api rewrite sets it from the browser's Host): direct calls
 * to the API have none and keep working. A spoofed header can only add one
 * redirect to our own base URL. `canonical=1` marks the hop, so a proxy that
 * keeps reporting another host cannot loop the browser.
 */
export function canonicalSignInUrl(
	ctx: GenericEndpointContext,
	input: Record<string, unknown> & { canonical?: "1" | undefined }
): string | null {
	const forwarded = ctx.headers
		?.get("x-forwarded-host")
		?.split(FORWARDED_HOST_SPLIT_RE)[0];
	if (!forwarded) {
		return null;
	}
	const base = new URL(ctx.context.baseURL);
	let hostname: string;
	try {
		({ hostname } = new URL(`http://${forwarded}`));
	} catch {
		return null;
	}
	// Cookies ignore the port: only another hostname loses the state cookie.
	if (hostname === base.hostname) {
		return null;
	}
	if (input.canonical) {
		ctx.context.logger.warn(
			`steam sign-in still forwarded for ${hostname} after the hop to ${base.hostname}`
		);
		return null;
	}
	const url = new URL(`${ctx.context.baseURL}${SIGN_IN_PATH}`);
	for (const [key, value] of Object.entries(input)) {
		if (typeof value === "string" && key !== "canonical") {
			url.searchParams.set(key, value);
		}
	}
	url.searchParams.set("canonical", "1");
	return url.toString();
}
