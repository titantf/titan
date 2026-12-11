import {
	fetchWithTimeout,
	isUnauthorized,
	parseApiResponse,
	QUERY_TIMEOUT_MS,
} from "@hype/contracts/http-client";
import { newRequestId, REQUEST_ID_HEADER } from "@hype/contracts/request-id";

export { ApiError, isUnauthorized } from "@hype/contracts/http-client";

export interface ApiClientOptions {
	fetch?: typeof fetch;
	/** Extra headers on every request (e.g. `X-Hype-Client`). */
	headers?: Record<string, string>;
	/** Website origin; `/api/*` is proxied to the Hono server there. */
	siteOrigin: string;
}

/**
 * Read-only JSON client for the site's API. Extension pages with host
 * permissions send the site's session cookie (`credentials: "include"`) and
 * are exempt from CORS. Kept free of `browser.*` so it is unit-testable.
 */
export function createApiClient(options: ApiClientOptions) {
	const doFetch = options.fetch ?? fetch;
	const url = (path: string) => new URL(path, options.siteOrigin).href;

	async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
		const res = await fetchWithTimeout(
			doFetch,
			url(path),
			{
				credentials: "include",
				headers: {
					accept: "application/json",
					...options.headers,
					// One id per request, so its server-side event can be found.
					[REQUEST_ID_HEADER]: newRequestId(),
				},
				signal,
			},
			QUERY_TIMEOUT_MS
		);
		return ((await parseApiResponse<T>(res)) ?? null) as T;
	}

	/** GET that resolves to null when signed out (401). */
	async function getOrNull<T>(
		path: string,
		signal?: AbortSignal
	): Promise<T | null> {
		try {
			return await get<T>(path, signal);
		} catch (error) {
			if (isUnauthorized(error)) {
				return null;
			}
			throw error;
		}
	}

	return { get, getOrNull, url };
}

export type ApiClient = ReturnType<typeof createApiClient>;
