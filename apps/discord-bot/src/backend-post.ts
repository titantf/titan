// One POST to the backend's bot API (/api/discord/bot/*), for the parts of the
// presence service that work for the community server.
import type { RelayConfig } from "./dm-relay";

const TIMEOUT_MS = 10_000;

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/**
 * Resolves with the answer. Throws a message that holds no value or token.
 * `signal` gives the call up early.
 */
export type BackendPost = (
	path: string,
	body: unknown,
	signal?: AbortSignal
) => Promise<unknown>;

/** The backend answered, but not with a 2xx. */
export class BackendError extends Error {
	readonly status: number;

	constructor(status: number) {
		super(`backend answered ${status}`);
		this.status = status;
	}
}

export function backendPost(
	{ baseUrl, token }: RelayConfig,
	fetchImpl: FetchLike = fetch,
	timeoutMs = TIMEOUT_MS
): BackendPost {
	return async (path, body, signal) => {
		const timeout = AbortSignal.timeout(timeoutMs);
		const res = await fetchImpl(`${baseUrl}/api/discord/bot${path}`, {
			body: JSON.stringify(body),
			headers: {
				Authorization: `Bearer ${token}`,
				"Content-Type": "application/json",
			},
			method: "POST",
			redirect: "error",
			signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
		});
		if (!res.ok) {
			await res.body?.cancel();
			throw new BackendError(res.status);
		}
		return res.json();
	};
}
