import { createPolar, type Polar } from "@polar-sh/sdk/2026-10";

/**
 * The Polar API version every request is pinned to (#733): the SDK entry
 * imported above sends it as `Polar-Version`. Move this only after reading
 * Polar's API changelog for the new version. Webhook payloads have their own
 * version, set on the webhook endpoint in Polar.
 */
export const POLAR_API_VERSION = "2026-10";

/** Longest wait for one request; the SDK's own 5 s is short for a checkout. */
const TIMEOUT_SECONDS = 20;

export interface PolarConfig {
	POLAR_ACCESS_TOKEN?: string | undefined;
	POLAR_SERVER?: string | undefined;
}

/**
 * The only place a Polar SDK client is made; a test keeps it that way.
 * `baseUrl` is for tests with a local server.
 */
export function createPolarClient(
	config: PolarConfig,
	baseUrl?: string
): Polar {
	return createPolar({
		...(baseUrl ? { baseUrl } : {}),
		accessToken: config.POLAR_ACCESS_TOKEN ?? "",
		environment:
			config.POLAR_SERVER === "production" ? "production" : "sandbox",
		timeout: TIMEOUT_SECONDS,
	});
}
