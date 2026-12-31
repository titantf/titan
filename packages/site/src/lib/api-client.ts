/**
 * Browser fetch wrapper for the Hono API (same origin via Next rewrite).
 * JSON in/out, cookies included, non-2xx → ApiError with the server's
 * `{ error: { code, message, details } }`.
 *
 * Every mutation (POST/PUT/PATCH/DELETE) carries a fresh `Idempotency-Key`,
 * and the same mutation sent again while the first is still in flight joins
 * it (double click, doubled Enter): one request, one result for both.
 * A POST or DELETE that got no answer (network error, timeout, 5xx) keeps
 * its key: the same call again is a retry of it, not a second action
 * (@hype/contracts/unanswered-keys). It is kept in the tab, so also after a
 * page change or a reload. The keys of components (./attempt-keys.ts) are
 * remembered the same way.
 * To hold the key of an attempt yourself (its body changes between tries, or
 * it must live longer than the page), create it once and pass it every time:
 *   const key = newIdempotencyKey();
 *   await api.post("/api/x", body, { idempotencyKey: key });
 *
 * A staff request the API refuses until two-step sign-in is set up or
 * confirmed (#484) waits for that dialog (./two-step-confirm.ts) and is then
 * sent once more, with the same key and body. Closing the dialog leaves the
 * refusal.
 *
 * What the in-game sign-in may not do (403 `SCOPE`, #1561) is thrown as a
 * FullSignInError (./full-sign-in.ts): the shared error states and toasts
 * then offer "Continue with Steam" instead of an error.
 *
 * A request the network never answered is thrown as a LostConnectionError
 * (@hype/contracts/lost-connection), so no notice says "Failed to fetch".
 */
import {
	fetchWithTimeout,
	MUTATION_TIMEOUT_MS,
	parseApiResponse as parseResponse,
} from "@hype/contracts/http-client";
import {
	IDEMPOTENCY_HEADER,
	isMutation,
	newIdempotencyKey,
} from "@hype/contracts/idempotency";
import { asLostConnection } from "@hype/contracts/lost-connection";
import { readLimitOf } from "@hype/contracts/read-limits";
import {
	createSingleFlight,
	mutationFlightKey,
} from "@hype/contracts/single-flight";
import { createUnansweredKeys } from "@hype/contracts/unanswered-keys";

import { asFullSignIn } from "@/lib/full-sign-in";
import { siteFetch } from "@/lib/platform";
import { learnServerClock } from "@/lib/server-clock";
import { withTwoStep } from "@/lib/two-step-confirm";

export {
	ApiError,
	attemptFinished,
	errorMessage,
	isUnauthorized,
	outcomeUncertain,
	RequestTimeoutError,
} from "@hype/contracts/http-client";
export { newIdempotencyKey } from "@hype/contracts/idempotency";

/**
 * `parseApiResponse` of the contracts, with the in-game sign-in's refusal as
 * a FullSignInError. Browser and server reads both go through it.
 */
export async function parseApiResponse<T>(res: Response): Promise<T> {
	try {
		return await parseResponse<T>(res);
	} catch (error) {
		throw asFullSignIn(error);
	}
}

/** `fetch` init plus the idempotency override (`false` = send no key). */
export type ApiRequestInit = RequestInit & {
	idempotencyKey?: string | false;
};

/** A change that sends a file, as long as media-upload.ts gives a picture. */
export const UPLOAD_TIMEOUT_MS = 180_000;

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

/** In-flight mutations of this page (double-submit guard). */
const inFlight = createSingleFlight();

/** The tab's own storage; none on the server or where it is blocked. */
function tabStorage(): Storage | undefined {
	try {
		return typeof window === "undefined" ? undefined : window.sessionStorage;
	} catch {
		// Blocked by the browser: the page keeps its keys in memory.
	}
}

/** Keys of this tab's mutations that got no answer (retry guard). */
const unanswered = createUnansweredKeys(Date.now, tabStorage());

/** A key for one attempt of a component (./attempt-keys.ts). */
export const newAttemptKey = unanswered.attemptKey;

function request<T>(
	method: string,
	path: string,
	body?: unknown,
	options: ApiRequestInit = {}
): Promise<T> {
	// An abortable request is the caller's own; never hand it to another.
	const key = options.signal
		? null
		: mutationFlightKey(method, path, body, options.idempotencyKey);
	if (!isMutation(method)) {
		return send<T>(method, path, body, options);
	}
	const comparable =
		key !== null && !new Headers(options.headers).has(IDEMPOTENCY_HEADER);
	return inFlight(key, () =>
		unanswered.run(
			{
				flight: comparable ? mutationFlightKey(method, path, body) : null,
				key: options.idempotencyKey,
				method,
				path,
			},
			(kept) =>
				send<T>(method, path, body, kept ? withKey(options, kept) : options)
		)
	);
}

const withKey = (
	options: ApiRequestInit,
	idempotencyKey: string
): ApiRequestInit => ({ ...options, idempotencyKey });

async function send<T>(
	method: string,
	path: string,
	body: unknown,
	options: ApiRequestInit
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
	// A request the Next proxy (or the network) never answers must end in an
	// error with a way to try again, not a spinner. For a mutation that is an
	// outcome-unknown error the UI can retry with the same key; a read waits as
	// long as the website's server does (#3477). The time stops when the answer
	// starts, so a slow connection may take longer to load it; an answer that
	// stops halfway ends in parseApiResponse (#5789).
	// The time runs while the request is sent, so a file gets longer.
	const changeLimit = isForm ? UPLOAD_TIMEOUT_MS : MUTATION_TIMEOUT_MS;
	const limit = isMutation(method) ? changeLimit : readLimitOf(path);
	const answer = () => fetchWithTimeout(siteFetch, path, requestInit, limit);
	const attempt = async () => {
		let res: Response;
		try {
			res = await answer();
		} catch (error) {
			throw asLostConnection(error);
		}
		learnServerClock(res.headers, isMutation(method));
		return await parseApiResponse<T>(res);
	};
	return await withTwoStep(attempt, isMutation(method));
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
