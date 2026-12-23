import {
	createPolar,
	createPolarCore,
	type Polar,
	type PolarCore,
} from "@polar-sh/sdk/2026-10";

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

function clientOptions(config: PolarConfig, baseUrl?: string) {
	return {
		...(baseUrl ? { baseUrl } : {}),
		accessToken: config.POLAR_ACCESS_TOKEN ?? "",
		environment:
			config.POLAR_SERVER === "production"
				? ("production" as const)
				: ("sandbox" as const),
		timeout: TIMEOUT_SECONDS,
	};
}

/**
 * The only file that makes Polar SDK clients; a test keeps it that way.
 * `baseUrl` is for tests with a local server.
 */
export function createPolarClient(
	config: PolarConfig,
	baseUrl?: string
): Polar {
	return createPolar(clientOptions(config, baseUrl));
}

/** The bare client the Better Auth plugin takes: it brings its own calls. */
export function createPolarCoreClient(
	config: PolarConfig,
	baseUrl?: string
): PolarCore {
	return createPolarCore(clientOptions(config, baseUrl));
}
