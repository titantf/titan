// Platform-free request/response helpers behind `apiFetch` (unit-tested
// with bun; keep react-native and Expo imports out of this file).
import {
	ApiError,
	MUTATION_TIMEOUT_MS,
	parseApiResponse,
	QUERY_TIMEOUT_MS,
} from "@hype/contracts/http-client";
import {
	IDEMPOTENCY_HEADER,
	isMutation,
	newIdempotencyKey,
} from "@hype/contracts/idempotency";
import { newRequestId, REQUEST_ID_HEADER } from "@hype/contracts/request-id";

export {
	ApiError,
	attemptFinished,
	isUnauthorized,
	nextPageParam,
	outcomeUncertain,
	RequestTimeoutError,
} from "@hype/contracts/http-client";

/** The server answered that the thing does not exist: asking again won't help. */
export const isNotFound = (error: unknown): boolean =>
	error instanceof ApiError && error.code === "NOT_FOUND";

/**
 * Why a load failed, in words for a player. A crash on the server, or a
 * proxy's page while it restarts, only says "Internal Server Error" or "Bad
 * Gateway". Except HTTP_WEB_PAGE: that text says it is the player's network.
 */
export function failureText(error: Error): string {
	const ours =
		error instanceof ApiError &&
		error.status >= 500 &&
		(error.code === "INTERNAL_ERROR" || error.code.startsWith("HTTP_")) &&
		error.code !== "HTTP_WEB_PAGE";
	return ours
		? "This is a problem on our side. Please try again in a moment."
		: error.message;
}

export type QueryValue = string | number | boolean | null | undefined;
export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface ApiRequestOptions {
	body?: unknown;
	/** Reuse one key (from `newIdempotencyKey()`) across retries of one attempt; `false` omits it. */
	idempotencyKey?: string | false;
	method?: HttpMethod;
	query?: Record<string, QueryValue>;
	signal?: AbortSignal;
}

/** Absolute URL for `path` on `base` with empty query values dropped. */
export function buildUrl(
	base: string,
	path: string,
	query?: Record<string, QueryValue>
): string {
	const url = new URL(path, base);
	for (const [key, value] of Object.entries(query ?? {})) {
		if (value !== undefined && value !== null && value !== "") {
			url.searchParams.set(key, String(value));
		}
	}
	return url.toString();
}

/**
 * Method, headers and body for one API call: a fresh `X-Request-Id` per
 * attempt and a fresh Idempotency-Key per mutation.
 */
export function buildInit(
	options: ApiRequestOptions,
	extraHeaders: Record<string, string> = {}
): RequestInit & { headers: Record<string, string>; method: HttpMethod } {
	const method = options.method ?? "GET";
	const headers: Record<string, string> = {
		accept: "application/json",
		...extraHeaders,
		[REQUEST_ID_HEADER]: newRequestId(),
	};
	if (options.body !== undefined) {
		headers["content-type"] = "application/json";
	}
	if (isMutation(method) && options.idempotencyKey !== false) {
		headers[IDEMPOTENCY_HEADER] = options.idempotencyKey ?? newIdempotencyKey();
	}
	return {
		body: options.body === undefined ? undefined : JSON.stringify(options.body),
		headers,
		method,
		signal: options.signal,
	};
}

/**
 * Parse a response (`parseApiResponse` from `@hype/contracts/http-client`,
 * shared with web and the extension): non-2xx throws `ApiError`; an empty
 * body is `null` (TanStack Query data may not be undefined).
 */
export async function parseResponse<T>(res: Response): Promise<T> {
	return ((await parseApiResponse<T>(res)) ?? null) as T;
}

/**
 * Client-side deadline per request: React Native's Android client never
 * times out and iOS waits 60 s, so a half-open connection would leave a
 * mutation pending forever. The timeout is a transient, outcome-unknown
 * failure (same-key retry, "may have gone through" copy).
 */
export const requestTimeoutMs = (method: HttpMethod = "GET"): number =>
	isMutation(method) ? MUTATION_TIMEOUT_MS : QUERY_TIMEOUT_MS;
