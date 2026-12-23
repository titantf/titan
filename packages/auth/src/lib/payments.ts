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

export interface PolarSandboxCall {
	body?: unknown;
	/** Tests only: answers instead of the network. */
	fetcher?: (request: Request) => Promise<Response>;
	method: "DELETE" | "GET" | "PATCH" | "POST";
	path: string;
	token: string;
}

/**
 * One plain request to Polar's sandbox, with the pinned version, for the card
 * test (#1566). The address is fixed, so a live token is refused.
 */
export async function polarSandbox<T>(call: PolarSandboxCall): Promise<T> {
	const { body, fetcher = fetch, method, path, token } = call;
	const res = await fetcher(
		new Request(`https://sandbox-api.polar.sh/v1${path}`, {
			body: body === undefined ? null : JSON.stringify(body),
			headers: {
				authorization: `Bearer ${token}`,
				"content-type": "application/json",
				"polar-version": POLAR_API_VERSION,
			},
			method,
		})
	);
	const text = await res.text();
	if (!res.ok) {
		throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 500)}`);
	}
	return (text ? JSON.parse(text) : null) as T;
}
