import { unreachableReason } from "./api-down";
import type { ApiProbe } from "./api-watch";

/**
 * Web health probes (route handlers `app/healthz` and `app/readyz`, excluded
 * from `proxy.ts`): `/healthz` is a static liveness check; `/readyz` is ready
 * only when the API behind the `/api` rewrite reports ready within 1 s. The
 * proxy's API watch uses the same probe (lib/api-watch.ts); a failure is
 * named by the shared detector (lib/api-down.ts `unreachableReason`).
 */
const TRAILING_SLASH = /\/$/;
export const API_READY_TIMEOUT_MS = 1000;

export async function checkApiReady(
	serverUrl: string,
	fetchImpl: typeof fetch = fetch,
	timeoutMs = API_READY_TIMEOUT_MS
): Promise<ApiProbe> {
	try {
		const res = await fetchImpl(
			`${serverUrl.replace(TRAILING_SLASH, "")}/readyz`,
			{ cache: "no-store", signal: AbortSignal.timeout(timeoutMs) }
		);
		// Release the socket: the watch probes every 5 s per replica.
		await res.body?.cancel().catch(() => undefined);
		return res.ok
			? { detail: "ready", ready: true }
			: { detail: `api ${res.status}`, ready: false };
	} catch (error) {
		const reason = unreachableReason(error);
		return {
			detail: reason
				? `api unreachable (${reason})`
				: `api probe failed (${error instanceof Error ? error.name : "error"})`,
			ready: false,
			...(reason === "TimeoutError" ? { slow: true } : {}),
		};
	}
}

export const noStoreHeaders = { "cache-control": "no-store" } as const;
