/**
 * Web health probes (route handlers `app/healthz` and `app/readyz`, excluded
 * from `proxy.ts`): `/healthz` is a static liveness check; `/readyz` is ready
 * only when the API behind the `/api` rewrite reports ready within 1 s.
 */
const TRAILING_SLASH = /\/$/u;
export const API_READY_TIMEOUT_MS = 1000;

export async function checkApiReady(
	serverUrl: string,
	fetchImpl: typeof fetch = fetch,
	timeoutMs = API_READY_TIMEOUT_MS
): Promise<{ ready: boolean; detail: string }> {
	try {
		const res = await fetchImpl(
			`${serverUrl.replace(TRAILING_SLASH, "")}/readyz`,
			{ cache: "no-store", signal: AbortSignal.timeout(timeoutMs) }
		);
		return res.ok
			? { detail: "ready", ready: true }
			: { detail: `api ${res.status}`, ready: false };
	} catch (error) {
		return {
			detail: `api unreachable (${error instanceof Error ? error.name : "error"})`,
			ready: false,
		};
	}
}

export const noStoreHeaders = { "cache-control": "no-store" } as const;
