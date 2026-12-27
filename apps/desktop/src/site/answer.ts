// A `site_api` answer (src-tauri/src/site_api.rs) as the `Response` the
// website's client reads. Pure, unit tested (answer.test.ts).

export interface SiteCall {
	body: string | null;
	idempotencyKey: string | null;
	method: string;
	path: string;
}

export interface SiteAnswer {
	body: string;
	cacheControl: string | null;
	contentType: string | null;
	/** When titan.tf answered, by its own clock (the site's server-clock.ts). */
	date: string | null;
	requestId: string | null;
	retryAfter: string | null;
	status: number;
}

/** No body for these, whatever the API sent. */
const EMPTY = new Set([204, 205, 304]);

/** Rejects like `fetch` when `signal` aborts first. */
export function abortable<T>(work: Promise<T>, signal?: AbortSignal | null) {
	if (!signal) {
		return work;
	}
	const aborted = () =>
		signal.reason ?? new DOMException("The call was stopped.", "AbortError");
	if (signal.aborted) {
		return Promise.reject(aborted());
	}
	return new Promise<T>((resolve, reject) => {
		const stop = () => reject(aborted());
		signal.addEventListener("abort", stop, { once: true });
		work.then(resolve, reject).finally(() => {
			signal.removeEventListener("abort", stop);
		});
	});
}

const DOWN = "titan.tf has a problem right now. Try again in a few minutes.";
const AGAIN = "Something went wrong. Try again.";

/** The API's `error` of a JSON answer; undefined for a page or no body. */
function apiError(body: string): unknown {
	try {
		return (JSON.parse(body) as { error?: unknown } | null)?.error;
	} catch {
		// A page or an empty body, so no error of the API.
	}
}

/**
 * The body of a failed answer. The website shows its message as it is, so a
 * fault of the server or of something before it (a gateway's HTML page) gets
 * plain words (#1380); the code stays, the website's client goes by it.
 */
function failedBody({ body, status }: SiteAnswer): string {
	const error = apiError(body);
	if (status < 500 && error !== undefined) {
		return body;
	}
	const known = typeof error === "object" && error !== null ? error : {};
	const message = status < 500 ? AGAIN : DOWN;
	return JSON.stringify({
		error: { code: `HTTP_${status}`, ...known, message },
	});
}

export function toResponse(answer: SiteAnswer): Response {
	const headers = new Headers();
	if (answer.contentType) {
		headers.set("content-type", answer.contentType);
	}
	if (answer.cacheControl) {
		headers.set("cache-control", answer.cacheControl);
	}
	if (answer.date) {
		headers.set("date", answer.date);
	}
	if (answer.requestId) {
		headers.set("x-request-id", answer.requestId);
	}
	if (answer.retryAfter) {
		headers.set("retry-after", answer.retryAfter);
	}
	let body: string | null = answer.body;
	if (EMPTY.has(answer.status)) {
		body = null;
	} else if (answer.status >= 400) {
		body = failedBody(answer);
		headers.set("content-type", "application/json");
	}
	return new Response(body, { headers, status: answer.status });
}
