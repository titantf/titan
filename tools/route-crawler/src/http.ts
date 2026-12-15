/**
 * Polite, timed HTTP for the crawler. Two pacers: API calls (`/api/...`) at
 * most 5 per second (Cloudflare blocks over 100 per 10 s from one address)
 * and pages at a gentler rate. The
 * session cookie, when given, is sent but never stored in a result or log.
 */

/** Hard ceiling for API calls per second from this tool. */
import { setTimeout as wait } from "node:timers/promises";

export const MAX_API_PER_SECOND = 5;
const BODY_LIMIT = 2_000_000;
/** How long a server-sent event stream is read for its first event. */
export const STREAM_READ_MS = 5000;
const EVENT_END = /\r?\n\r?\n/;
const EVENT_STREAM = "text/event-stream";

export class Pacer {
	readonly #intervalMs: number;
	#next = 0;
	readonly #now: () => number;
	readonly #sleep: (ms: number) => Promise<void>;

	constructor(
		perSecond: number,
		now: () => number = Date.now,
		sleep: (ms: number) => Promise<void> = (ms) => wait(ms)
	) {
		if (!(perSecond > 0)) {
			throw new Error("rate must be above 0 per second");
		}
		this.#intervalMs = 1000 / perSecond;
		this.#now = now;
		this.#sleep = sleep;
	}

	/** Resolves when the next request may start. */
	async wait(): Promise<void> {
		const now = this.#now();
		const start = Math.max(now, this.#next);
		this.#next = start + this.#intervalMs;
		if (start > now) {
			await this.#sleep(start - now);
		}
	}
}

/** The API rate asked for, capped at the ceiling. */
export const apiRate = (asked: number) =>
	Math.min(Math.max(asked, 0.1), MAX_API_PER_SECOND);

export interface Timed {
	body: string;
	contentType: string;
	/** Network or timeout error text (no response). */
	error?: string;
	/** Redirect target for 3xx (redirects are not followed). */
	location?: string;
	/** The answer's `x-request-id` (the server log's key for it). */
	requestId?: string;
	status: number;
	/** A server-sent event stream: `body` is its first event (or what came). */
	stream?: boolean;
	/** Time until the body was read. */
	totalMs: number;
	/** Time until the response headers arrived. */
	ttfbMs: number;
}

export interface FetchOptions {
	accept: "html" | "json";
	cookie?: string;
	timeoutMs: number;
}

const ACCEPT = {
	html: "text/html,application/xhtml+xml",
	json: "application/json",
} as const;

/** GET one URL without following redirects; never throws. */
export async function timedGet(
	url: string,
	options: FetchOptions,
	fetchImpl: typeof fetch = fetch
): Promise<Timed> {
	const headers: Record<string, string> = {
		accept: ACCEPT[options.accept],
		"user-agent": "hype-route-crawler/1",
	};
	if (options.cookie) {
		headers.cookie = options.cookie;
	}
	const started = performance.now();
	try {
		const response = await fetchImpl(url, {
			headers,
			redirect: "manual",
			signal: AbortSignal.timeout(options.timeoutMs),
		});
		const ttfbMs = performance.now() - started;
		const contentType = response.headers.get("content-type") ?? "";
		const stream = contentType.includes(EVENT_STREAM);
		const body = stream
			? await firstEvent(response, STREAM_READ_MS)
			: (await response.text()).slice(0, BODY_LIMIT);
		return {
			body,
			contentType,
			location: response.headers.get("location") ?? undefined,
			requestId: response.headers.get("x-request-id") ?? undefined,
			status: response.status,
			...(stream ? { stream } : {}),
			totalMs: performance.now() - started,
			ttfbMs,
		};
	} catch (error) {
		const elapsed = performance.now() - started;
		return {
			body: "",
			contentType: "",
			error: error instanceof Error ? error.name : "error",
			status: 0,
			totalMs: elapsed,
			ttfbMs: elapsed,
		};
	}
}

/**
 * Read a server-sent event stream until its first event ends (a blank line)
 * or `limitMs` pass, then close it. Never waits for the stream to end.
 */
export async function firstEvent(
	response: Response,
	limitMs: number
): Promise<string> {
	const reader = response.body?.getReader();
	if (!reader) {
		return "";
	}
	const decoder = new TextDecoder();
	let text = "";
	const deadline = performance.now() + limitMs;
	const timer = new AbortController();
	try {
		while (!EVENT_END.test(text) && text.length < BODY_LIMIT) {
			const left = deadline - performance.now();
			if (left <= 0) {
				break;
			}
			const next = await Promise.race([
				reader.read(),
				wait(left, null, { signal: timer.signal }).catch(() => null),
			]);
			if (!next || next.done) {
				break;
			}
			text += decoder.decode(next.value, { stream: true });
		}
	} finally {
		timer.abort();
		await reader.cancel().catch(() => undefined);
	}
	return text;
}
