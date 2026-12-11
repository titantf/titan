/**
 * Browser fetch wrapper for the Hono API (same origin via Next rewrite).
 * JSON in/out, cookies included, non-2xx → ApiError with the server's
 * `{ error: { code, message, details } }`.
 *
 * Every mutation (POST/PUT/PATCH/DELETE) carries a fresh `Idempotency-Key`.
 * To retry the *same* logical attempt (e.g. after a network error), create a
 * key once and pass it on every try:
 *   const key = newIdempotencyKey();
 *   await api.post("/api/x", body, { idempotencyKey: key });
 */
import {
	fetchWithTimeout,
	MUTATION_TIMEOUT_MS,
	parseApiResponse,
} from "@hype/contracts/http-client";
import {
	IDEMPOTENCY_HEADER,
	isMutation,
	newIdempotencyKey,
} from "@hype/contracts/idempotency";

export {
	ApiError,
	attemptFinished,
	errorMessage,
	isUnauthorized,
	outcomeUncertain,
	parseApiResponse,
	RequestTimeoutError,
} from "@hype/contracts/http-client";
export { newIdempotencyKey } from "@hype/contracts/idempotency";

/** `fetch` init plus the idempotency override (`false` = send no key). */
export type ApiRequestInit = RequestInit & {
	idempotencyKey?: string | false;
};

/** Query keys of an API GET; null and undefined keys are left out. */
export type Query = Record<
	string,
	string | number | boolean | null | undefined
>;

export function withQuery(path: string, query?: Query): string {
	if (!query) {
		return path;
	}
	const params = new URLSearchParams();
	for (const [key, value] of Object.entries(query)) {
		if (value !== undefined && value !== null) {
			params.set(key, String(value));
		}
	}
	const qs = params.toString();
	return qs ? `${path}${path.includes("?") ? "&" : "?"}${qs}` : path;
}

async function request<T>(
	method: string,
	path: string,
	body?: unknown,
	options: ApiRequestInit = {}
): Promise<T> {
	const { idempotencyKey, ...init } = options;
	const isForm = typeof FormData !== "undefined" && body instanceof FormData;
	const headers = new Headers(init.headers);
	if (
		isMutation(method) &&
		idempotencyKey !== false &&
		!headers.has(IDEMPOTENCY_HEADER)
	) {
		headers.set(IDEMPOTENCY_HEADER, idempotencyKey ?? newIdempotencyKey());
	}
	if (body !== undefined && !isForm) {
		headers.set("Content-Type", "application/json");
	}
	headers.set("Accept", "application/json");
	let payload: BodyInit | undefined;
	if (isForm) {
		payload = body;
	} else if (body !== undefined) {
		payload = JSON.stringify(body);
	}
	const requestInit: RequestInit = {
		...init,
		body: payload,
		credentials: "include",
		headers,
		method,
	};
	// Mutations get a deadline of their own: a request the Next proxy (or
	// the network) never answers must end in an outcome-unknown error the
	// UI can retry with the same key, not a spinner.
	const res = isMutation(method)
		? await fetchWithTimeout(fetch, path, requestInit, MUTATION_TIMEOUT_MS)
		: await fetch(path, requestInit);
	return parseApiResponse<T>(res);
}

export const api = {
	delete: <T>(path: string, body?: unknown, init?: ApiRequestInit) =>
		request<T>("DELETE", path, body, init),
	get: <T>(path: string, query?: Query, init?: RequestInit) =>
		request<T>("GET", withQuery(path, query), undefined, init),
	patch: <T>(path: string, body?: unknown, init?: ApiRequestInit) =>
		request<T>("PATCH", path, body ?? {}, init),
	post: <T>(path: string, body?: unknown, init?: ApiRequestInit) =>
		request<T>("POST", path, body ?? {}, init),
	put: <T>(path: string, body?: unknown, init?: ApiRequestInit) =>
		request<T>("PUT", path, body ?? {}, init),
};
