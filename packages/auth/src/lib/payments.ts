import type { PolarOptions } from "@polar-sh/sdk/2026-10";
import { createPolar, createPolarCore } from "@polar-sh/sdk/2026-10";

export interface PolarConfig {
	POLAR_ACCESS_TOKEN?: string | undefined;
	POLAR_SERVER?: string | undefined;
}

/** Where a Polar client sends its requests (tests: a local server). */
export interface PolarTarget {
	baseUrl?: string;
}

function polarOptions(
	config: PolarConfig,
	target: PolarTarget = {}
): PolarOptions {
	return {
		accessToken: config.POLAR_ACCESS_TOKEN ?? "",
		environment:
			config.POLAR_SERVER === "production" ? "production" : "sandbox",
		...(target.baseUrl ? { baseUrl: target.baseUrl } : {}),
		// No client-wide limit (the SDK's default is 5 s): callers that need
		// one set it per call (the renewal-stop gateway: 20 s).
		timeout: undefined,
	};
}

/** The core client the Better Auth Polar plugin takes (`polar({ client })`). */
export function createPolarCoreClient(config: PolarConfig) {
	return createPolarCore(polarOptions(config));
}

/** The full Polar API client (checkouts, subscriptions, ...). */
export function createPolarClient(
	config: PolarConfig,
	target: PolarTarget = {}
) {
	return createPolar(polarOptions(config, target));
}
