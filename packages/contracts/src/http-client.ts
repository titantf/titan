/**
 * The client half of the API's error contract, shared by web, native and the
 * extension (each keeps only its own fetch, cookie and bearer wiring).
 *
 * Zod-free and import-free apart from the dependency-free `./errors` types
 * and `./request-id` constant, so it can sit in every client bundle.
 */
import type { ApiErrorBody } from "./errors";
import { REQUEST_ID_HEADER } from "./request-id";

/** Error thrown for every non-2xx API response. */
export class ApiError extends Error {
	readonly status: number;
	/** The server's `error.code` (`HTTP_<status>` when the body was not the API's JSON). */
	readonly code: string;
	readonly details?: unknown;
	/** The server's id for the failed request (quote it in support tickets). */
	readonly requestId?: string;
	/** `Retry-After` in milliseconds, when the response carried one. */
	readonly retryAfterMs?: number;
	constructor(
		status: number,
		code: string,
		message: string,
		details?: unknown,
		requestId?: string,
		retryAfterMs?: number
	) {
		super(message);
		this.name = "ApiError";
		this.status = status;
		this.code = code;
		this.details = details;
		this.requestId = requestId;
		this.retryAfterMs = retryAfterMs;
	}
}

/** A request the client gave up on after `ms` (no answer: the outcome is unknown). */
export class RequestTimeoutError extends Error {
	readonly timeoutMs: number;
	constructor(timeoutMs: number, options?: { cause?: unknown }) {
		super("The request timed out", options);
		this.name = "RequestTimeoutError";
		this.timeoutMs = timeoutMs;
	}
}

/** Mutations: longer than the API's 12 s commit budget, shorter than a proxy's 30 s. */
export const MUTATION_TIMEOUT_MS = 20_000;
/** Reads. */
export const QUERY_TIMEOUT_MS = 15_000;
/** Longest pause between two parts of an answer that has started (#5789). */
export const BODY_STALL_MS = 15_000;
/** The whole answer, where its parts can't be seen (React Native). */
export const BODY_WHOLE_MS = 60_000;

const RETRY_AFTER_SECONDS = /^\d+$/;
/** Longest Retry-After a client honours (a bogus value must not park it for hours). */
export const MAX_RETRY_AFTER_MS = 5 * 60_000;

/** `Retry-After` (delta seconds or an HTTP date) in ms, or undefined. */
export function parseRetryAfter(
	value: string | null | undefined,
	now = Date.now()
): number | undefined {
	const text = value?.trim();
	if (!text) {
		return;
	}
	let ms: number;
	if (RETRY_AFTER_SECONDS.test(text)) {
		ms = Number(text) * 1000;
	} else {
		const at = Date.parse(text);
		if (Number.isNaN(at)) {
			return;
		}
		ms = at - now;
	}
	return Math.min(Math.max(ms, 0), MAX_RETRY_AFTER_MS);
}

const WEB_PAGE_MESSAGE =
	"Your network answered with a web page instead of Titan's data. Check your connection, then try again.";

/** `work`, or a {@link RequestTimeoutError} when it takes longer than `ms`. */
async function within<T>(work: Promise<T>, ms: number): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<never>((_resolve, reject) => {
		timer = setTimeout(() => reject(new RequestTimeoutError(ms)), ms);
	});
	try {
		return await Promise.race([work, late]);
	} finally {
		clearTimeout(timer);
	}
}

/**
 * The text of an answer. The limit starts again with each part, so a large
 * answer on a slow connection arrives, and one that stops halfway ends in a
 * {@link RequestTimeoutError} instead of never.
 */
async function readBody(
	res: Response,
	stallMs: number,
	wholeMs: number
): Promise<string> {
	const reader = res.body?.getReader?.();
	if (!reader) {
		return await within(res.text(), wholeMs);
	}
	const decoder = new TextDecoder();
	let text = "";
	try {
		for (;;) {
			// biome-ignore lint/performance/noAwaitInLoops: a stream is read in order
			const { done, value } = await within(reader.read(), stallMs);
			if (done) {
				return text + decoder.decode();
			}
			text += decoder.decode(value, { stream: true });
		}
	} catch (error) {
		// Not awaited: a dead connection may never confirm it.
		reader.cancel(error).catch(() => undefined);
		throw error;
	}
}

/**
 * Body of a response: undefined when empty (204), JSON when the API says
 * so (or the untyped body parses as JSON), otherwise the text. Non-2xx throws {@link ApiError} with the server's
 * `{ error: { code, message, details, requestId } }`, or `HTTP_<status>`
 * when the body is not that JSON (a proxy's plain-text 500/502/504).
 * A web page with status 200 is not the API's either (the sign-in page of a
 * hotel's Wi-Fi, a filter): an error too, or a part of the page crashes on it.
 * An answer that stops halfway is a {@link RequestTimeoutError}.
 */
export async function parseApiResponse<T>(
	res: Response,
	stallMs = BODY_STALL_MS,
	wholeMs = BODY_WHOLE_MS
): Promise<T> {
	const text = await readBody(res, stallMs, wholeMs);
	if (res.ok) {
		if (!text) {
			return undefined as T;
		}
		const type = res.headers.get("content-type") ?? "";
		if (type.includes("json")) {
			return JSON.parse(text) as T;
		}
		if (type.includes("text/html")) {
			throw new ApiError(502, "HTTP_WEB_PAGE", WEB_PAGE_MESSAGE);
		}
		// Untyped bodies (tests, some proxies): JSON when it parses, else text.
		try {
			return JSON.parse(text) as T;
		} catch {
			return text as T;
		}
	}
	let error: Partial<ApiErrorBody["error"]> | undefined;
	try {
		error = (JSON.parse(text) as Partial<ApiErrorBody> | null)?.error;
	} catch {
		error = undefined;
	}
	throw new ApiError(
		res.status,
		error?.code ?? `HTTP_${res.status}`,
		error?.message || res.statusText || `Request failed (${res.status})`,
		error?.details,
		error?.requestId ?? res.headers.get(REQUEST_ID_HEADER) ?? undefined,
		parseRetryAfter(res.headers.get("retry-after"))
	);
}

export const isApiError = (error: unknown): error is ApiError =>
	error instanceof ApiError;

export const isUnauthorized = (error: unknown): boolean =>
	error instanceof ApiError && error.status === 401;

/** The API itself answered (its JSON error), not a proxy or the network. */
const fromApi = (error: ApiError) => !error.code.startsWith("HTTP_");

/** Codes after which the request may or may not have been applied. */
const UNKNOWN_OUTCOME_CODES = new Set([
	"OUTCOME_UNKNOWN",
	"IN_PROGRESS",
	"IDEMPOTENT_REPLAY_UNAVAILABLE",
]);

/**
 * The mutation may have gone through although no success came back: a
 * network error or timeout, `OUTCOME_UNKNOWN`, `IN_PROGRESS`,
 * `IDEMPOTENT_REPLAY_UNAVAILABLE`, or a 5xx that is not the API's own JSON
 * (a proxy gave up while the API kept working). Clients refetch balances
 * and lists after one of these instead of trusting what they show.
 */
export function outcomeUncertain(error: unknown): boolean {
	if (!(error instanceof ApiError)) {
		return true;
	}
	if (UNKNOWN_OUTCOME_CODES.has(error.code)) {
		return true;
	}
	return error.status >= 500 && !fromApi(error);
}

/** Statuses whose same-key retry can still succeed. */
const RETRYABLE_STATUS = new Set([408, 425, 429]);

/**
 * The attempt is over: retrying it with the same Idempotency-Key cannot
 * succeed (a validation or business error, `IDEMPOTENCY_KEY_REUSED`,
 * `IDEMPOTENT_REPLAY_UNAVAILABLE`…), so the client retires the key and the
 * next click is a new attempt. Network errors, 5xx, 408/425/429 and
 * `IN_PROGRESS` keep the key (a retry replays instead of acting twice).
 */
export function attemptFinished(error: unknown): boolean {
	if (!(error instanceof ApiError)) {
		return false;
	}
	if (error.status >= 500 || RETRYABLE_STATUS.has(error.status)) {
		return false;
	}
	return error.code !== "IN_PROGRESS";
}

/** Human message for an error thrown by an API client. */
export function errorMessage(
	error: unknown,
	fallback = "Something went wrong"
): string {
	if (error instanceof Error && error.message) {
		return error.message;
	}
	return fallback;
}

/**
 * An AbortSignal that fires after `ms` (and when `outer` aborts), plus a
 * `clear()` for when the response arrived. Built on `setTimeout` instead of
 * `AbortSignal.timeout`/`any`, which React Native lacks.
 */
export function timeoutSignal(
	ms: number,
	outer?: AbortSignal | null
): { clear: () => void; signal: AbortSignal; timedOut: () => boolean } {
	const controller = new AbortController();
	let fired = false;
	const timer = setTimeout(() => {
		fired = true;
		controller.abort(new RequestTimeoutError(ms));
	}, ms);
	const onAbort = () => controller.abort(outer?.reason);
	if (outer?.aborted) {
		controller.abort(outer.reason);
	} else {
		outer?.addEventListener("abort", onAbort, { once: true });
	}
	return {
		clear: () => {
			clearTimeout(timer);
			outer?.removeEventListener("abort", onAbort);
		},
		signal: controller.signal,
		timedOut: () => fired,
	};
}

/**
 * `fetch` with a client-side deadline: past `ms` the request is aborted and
 * a {@link RequestTimeoutError} is thrown (a transient, outcome-unknown
 * failure, so the same-key retry and the "may have gone through" copy
 * apply). An abort from the caller's own signal is rethrown unchanged.
 * The deadline ends when the answer starts; {@link parseApiResponse} has its
 * own for the rest of it.
 */
export async function fetchWithTimeout(
	doFetch: (input: string, init: RequestInit) => Promise<Response>,
	input: string,
	init: RequestInit,
	ms: number
): Promise<Response> {
	const deadline = timeoutSignal(ms, init.signal);
	try {
		return await doFetch(input, { ...init, signal: deadline.signal });
	} catch (error) {
		if (deadline.timedOut()) {
			throw new RequestTimeoutError(ms, { cause: error });
		}
		throw error;
	} finally {
		deadline.clear();
	}
}

/**
 * Normalize a "load more" page during the move to cursor feeds: returns the
 * value to request the next page with, or null on the last page. Accepts
 * `{ nextCursor }` (current standard) and the older `{ page, hasMore }`.
 */
export function nextPageParam(page: {
	hasMore?: boolean;
	nextCursor?: string | null;
	page?: number;
}): { cursor: string } | { page: number } | null {
	if ("nextCursor" in page) {
		return page.nextCursor ? { cursor: page.nextCursor } : null;
	}
	if (page.hasMore && typeof page.page === "number") {
		return { page: page.page + 1 };
	}
	return null;
}

/** The platform-independent part of a crash report (`POST /api/core/client-errors`). */
export interface ClientErrorReportBase {
	message: string;
	name?: string;
	requestId?: string;
	route?: string;
	stack?: string;
}

/** Path of the crash-report intake. */
export const CLIENT_ERRORS_PATH = "/api/core/client-errors";

/** Fields every client reports for `error` thrown on `route`, truncated to the intake's limits. */
export function clientErrorFields(
	error: Error & { requestId?: string },
	route?: string
): ClientErrorReportBase {
	return {
		message: String(error.message || error.name || "Error").slice(0, 500),
		name: error.name.slice(0, 64),
		requestId: error.requestId?.slice(0, 64),
		route: route?.split("?")[0]?.slice(0, 200),
		stack: error.stack?.slice(0, 4000),
	};
}

/** Once per error object, at most `max` reports per page load / app session. */
export function createReportGate(max = 5) {
	const seen = new WeakSet<object>();
	let count = 0;
	return (error: object): boolean => {
		if (seen.has(error) || count >= max) {
			return false;
		}
		seen.add(error);
		count += 1;
		return true;
	};
}
