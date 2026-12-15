/**
 * The one way the website reads a file from the downloads origin (the
 * launcher feed, the `.sha256` files beside the installers and the check
 * that each installer answers): a fixed URL
 * the caller has already checked, no redirects, never Next's data cache, a
 * shared deadline and a byte cap on the body. Never throws: every failure is
 * a reason the caller drops the file for and logs.
 *
 * Why not the data cache: Next reads every cached body in full on its own
 * clone (past our byte cap), refreshes a stale entry without our signal
 * (past our deadline) and stores only 200 answers (a feed that turns 404
 * would stay on the page). The per-process memo in load.ts is the only cache.
 */

/**
 * Seconds one load of the feed and its sidecars is kept per process (the
 * memo in load.ts, failures included). /downloads uses the same number as
 * its `revalidate`.
 */
export const LAUNCHER_FEED_REVALIDATE_SECONDS = 300;
/**
 * One budget for a whole load: the feed and every sidecar read share it, so
 * a slow downloads host costs a render at most this long.
 */
export const LAUNCHER_FETCH_TIMEOUT_MS = 3000;

/**
 * The init every downloads read sends: no data cache, no redirects. Next's
 * fetch passes a `no-store` request straight to the runtime with our signal
 * and hands back the runtime's own response, so the byte cap and the
 * deadline act on the real connection.
 */
export const DOWNLOADS_FETCH_INIT = {
	cache: "no-store",
	redirect: "error",
} as const satisfies RequestInit;

export type DownloadsFetch = (
	input: string,
	init: RequestInit
) => Promise<Response>;

export type FetchFailure =
	/** 404 or 410: the file is not there. */
	| "missing"
	/** Any answer but 200, 3xx, 404 and 410. */
	| "http"
	/** A 3xx: files are never read through a redirect. */
	| "redirect"
	/** The shared deadline passed (request or body). */
	| "timeout"
	/** DNS, refused connection, TLS. */
	| "network";

export type ReadFailure = FetchFailure | "oversize";

export interface Failure<Reason extends string> {
	/** A short, URL-free description for the log. */
	detail: string;
	ok: false;
	reason: Reason;
}

export const failure = <Reason extends string>(
	reason: Reason,
	detail: string
): Failure<Reason> => ({ detail, ok: false, reason });

/** A URL as logs may show it: origin and path, never a query or fragment. */
export const logUrl = (url: URL) => `${url.origin}${url.pathname}`;

/**
 * The longest detail a log line carries, in characters. An "invalid" detail
 * quotes the feed (a platform key can be as long as the feed itself).
 */
export const LOG_DETAIL_MAX_CHARS = 120;

/**
 * A detail as logs may show it: at most LOG_DETAIL_MAX_CHARS characters,
 * cut on a character (never inside a surrogate pair) and marked with "…".
 */
export function logDetail(detail: string): string {
	const chars = Array.from(detail);
	return chars.length <= LOG_DETAIL_MAX_CHARS
		? detail
		: `${chars.slice(0, LOG_DETAIL_MAX_CHARS - 1).join("")}…`;
}

const REDIRECT = /redirect/i;

function errorCode(error: unknown): string {
	if (!(error instanceof Error)) {
		return String(error);
	}
	const { code } = error as { code?: unknown };
	return typeof code === "string" ? code : error.name;
}

/**
 * Sorts a rejected fetch or body read. The detail is the error's code or
 * name, never its message: runtimes put the requested URL in the message.
 * Bun names a refused redirect `UnexpectedRedirect`; Node (undici) throws
 * "fetch failed" with the cause "unexpected redirect".
 */
export function fetchErrorFailure(
	error: unknown
): Failure<"timeout" | "redirect" | "network"> {
	const name = error instanceof Error ? error.name : "";
	if (name === "TimeoutError" || name === "AbortError") {
		return failure("timeout", name);
	}
	const cause = error instanceof Error ? error.cause : undefined;
	const causeText = cause instanceof Error ? cause.message : String(cause);
	if (REDIRECT.test(errorCode(error)) || REDIRECT.test(causeText)) {
		return failure("redirect", "redirect refused");
	}
	const causeCode = cause === undefined ? "" : errorCode(cause);
	return failure("network", causeCode || errorCode(error));
}

export interface DownloadRequest {
	accept: string;
	/** GET when left out. */
	method?: "GET" | "HEAD";
	/** A `Range` header value, such as `bytes=0-0`. */
	range?: string;
	signal: AbortSignal;
}

/**
 * Sends one request to the downloads origin with DOWNLOADS_FETCH_INIT. Only
 * a rejection is a failure here; the caller judges the status.
 */
export async function sendDownload(
	fetcher: DownloadsFetch,
	url: URL,
	{ accept, method, range, signal }: DownloadRequest
): Promise<{ ok: true; response: Response } | Failure<FetchFailure>> {
	try {
		const response = await fetcher(url.href, {
			...DOWNLOADS_FETCH_INIT,
			headers: range ? { accept, range } : { accept },
			...(method ? { method } : {}),
			signal,
		});
		return { ok: true, response };
	} catch (error) {
		return fetchErrorFailure(error);
	}
}

/**
 * Why an answer is not one the caller can use, or null when it is: a 3xx
 * (a fetcher that does not refuse redirects itself), 404 and 410, and every
 * status `isOk` refuses.
 */
export function answerFailure(
	response: Response,
	isOk: (status: number) => boolean
): Failure<FetchFailure> | null {
	const { status } = response;
	if (
		response.redirected ||
		response.type === "opaqueredirect" ||
		(status >= 300 && status < 400)
	) {
		return failure("redirect", `HTTP ${status}`);
	}
	if (status === 404 || status === 410) {
		return failure("missing", `HTTP ${status}`);
	}
	return isOk(status) ? null : failure("http", `HTTP ${status}`);
}

/**
 * GETs one file. Only a 200 is an answer: a 3xx, 404 and 410 and every
 * other status are failures.
 */
export async function fetchDownload(
	fetcher: DownloadsFetch,
	url: URL,
	{ accept, signal }: { accept: string; signal: AbortSignal }
): Promise<{ ok: true; response: Response } | Failure<FetchFailure>> {
	const sent = await sendDownload(fetcher, url, { accept, signal });
	if (!sent.ok) {
		return sent;
	}
	return answerFailure(sent.response, (status) => status === 200) ?? sent;
}

const declaredLength = (response: Response) => {
	const header = response.headers.get("content-length");
	return header === null ? null : Number(header);
};

/**
 * The body as UTF-8 text, at most `maxBytes`. Counts the bytes as they
 * arrive (a Content-Length above the cap only refuses early; a missing or
 * wrong one is not trusted) and cancels the stream once it is over.
 */
export async function readCapped(
	response: Response,
	maxBytes: number
): Promise<{ ok: true; text: string } | Failure<ReadFailure | "format">> {
	const declared = declaredLength(response);
	if (declared !== null && declared > maxBytes) {
		await response.body?.cancel().catch(() => undefined);
		return failure("oversize", `Content-Length ${declared}`);
	}
	const chunks: Uint8Array[] = [];
	let total = 0;
	try {
		const reader = response.body?.getReader();
		while (reader) {
			// biome-ignore lint/performance/noAwaitInLoops: a stream gives its chunks one after another, and the count stops it
			const { done, value } = await reader.read();
			if (done) {
				break;
			}
			total += value.byteLength;
			if (total > maxBytes) {
				await reader.cancel().catch(() => undefined);
				return failure("oversize", `over ${maxBytes} bytes`);
			}
			chunks.push(value);
		}
	} catch (error) {
		return fetchErrorFailure(error);
	}
	const bytes = new Uint8Array(total);
	let at = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, at);
		at += chunk.byteLength;
	}
	try {
		return {
			ok: true,
			text: new TextDecoder("utf-8", { fatal: true }).decode(bytes),
		};
	} catch {
		return failure("format", "not UTF-8");
	}
}
