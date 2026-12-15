/**
 * Probe of the live stream (`GET /api/live`, Server-Sent Events) through a
 * public host: one request that must answer 200 `text/event-stream`, send
 * its `ready` event at once and then a heartbeat comment (`: hb`), which the
 * server writes every 15 s (apps/server/src/services/live/connection.ts).
 * A proxy that buffers the stream shows as no `ready` in time, one that cuts
 * it as an end before the heartbeat.
 *
 * A browser console line `GET /api/live net::ERR_FAILED` logged at the
 * moment a page is left is not a fault: it is the browser ending the open
 * stream of the page it leaves (checked 9 Dec 2026 against a local stream
 * that never fails, which logs the same line). Real faults show while the
 * page stays open: a status (503 while the hint feed is down, 429 over the
 * connect limit) or a reset, and those are what this probe reports.
 */
import { setTimeout as wait } from "node:timers/promises";

export const LIVE_PATH = "/api/live";
/** Long enough for one heartbeat (15 s) with slack for a slow first byte. */
export const LIVE_PROBE_MS = 20_000;
const EVENT_STREAM = "text/event-stream";
/** The `ready` event: its `event:` line, more field lines, a blank line. */
const READY_EVENT = /^event: ready\r?\n(?:[^\r\n]+\r?\n)*\r?\n/m;
/** A comment line (a heartbeat) that ends its event. */
const COMMENT_EVENT = /^:[^\r\n]*\r?\n\r?\n/m;

export type LiveVerdict =
	| "ok"
	| "refused"
	| "not-a-stream"
	| "buffered"
	| "cut"
	| "no-heartbeat"
	| "unreachable";

/** One chunk of the body and when it arrived (ms after the request). */
export interface LiveFrame {
	atMs: number;
	text: string;
}

export interface LiveRead {
	/** The stream ended (by the server or a proxy) before the probe stopped. */
	ended: boolean;
	frames: LiveFrame[];
}

export interface LiveProbe {
	contentType: string;
	/** Network error name when there was no response. */
	error?: string;
	/** First heartbeat after `ready` (ms after the request), if any. */
	heartbeatMs: number | null;
	/** `ready` complete (ms after the request), if any. */
	readyMs: number | null;
	status: number;
	verdict: LiveVerdict;
}

/** When `ready`, and after it a heartbeat, were complete in the frames. */
export function liveTimeline(frames: readonly LiveFrame[]): {
	heartbeatMs: number | null;
	readyMs: number | null;
} {
	let text = "";
	let readyMs: number | null = null;
	let readyEnd = 0;
	for (const frame of frames) {
		text += frame.text;
		if (readyMs === null) {
			const ready = READY_EVENT.exec(text);
			if (ready) {
				readyMs = frame.atMs;
				readyEnd = ready.index + ready[0].length;
			}
		}
		if (readyMs !== null && COMMENT_EVENT.test(text.slice(readyEnd))) {
			return { heartbeatMs: frame.atMs, readyMs };
		}
	}
	return { heartbeatMs: null, readyMs };
}

/** The verdict on one answer of `GET /api/live`. */
export function judgeLive(
	status: number,
	contentType: string,
	read: LiveRead
): Omit<LiveProbe, "error"> {
	const { heartbeatMs, readyMs } = liveTimeline(read.frames);
	const base = { contentType, heartbeatMs, readyMs, status };
	if (status !== 200) {
		return { ...base, verdict: "refused" };
	}
	if (!contentType.includes(EVENT_STREAM)) {
		return { ...base, verdict: "not-a-stream" };
	}
	if (readyMs === null) {
		return { ...base, verdict: read.ended ? "cut" : "buffered" };
	}
	if (heartbeatMs === null) {
		return { ...base, verdict: read.ended ? "cut" : "no-heartbeat" };
	}
	return { ...base, verdict: "ok" };
}

/**
 * Read the body with arrival times until a heartbeat followed `ready`, the
 * stream ended or `limitMs` passed, then close it.
 */
export async function readLive(
	response: Response,
	startedAt: number,
	limitMs: number,
	now: () => number = () => performance.now()
): Promise<LiveRead> {
	const reader = response.body?.getReader();
	if (!reader) {
		return { ended: true, frames: [] };
	}
	const decoder = new TextDecoder();
	const frames: LiveFrame[] = [];
	const deadline = startedAt + limitMs;
	const timer = new AbortController();
	let ended = false;
	try {
		while (liveTimeline(frames).heartbeatMs === null) {
			const left = deadline - now();
			if (left <= 0) {
				break;
			}
			const next = await Promise.race([
				reader.read(),
				wait(left, null, { signal: timer.signal }).catch(() => null),
			]);
			if (!next) {
				break;
			}
			if (next.done) {
				ended = true;
				break;
			}
			frames.push({
				atMs: Math.round(now() - startedAt),
				text: decoder.decode(next.value, { stream: true }),
			});
		}
	} catch {
		ended = true;
	} finally {
		timer.abort();
		await reader.cancel().catch(() => undefined);
	}
	return { ended, frames };
}

export interface LiveProbeOptions {
	/** Session Cookie header (sent, never returned or logged). */
	cookie?: string;
	fetchImpl?: typeof fetch;
	limitMs?: number;
}

/** One `GET /api/live` against `base`; never throws. */
export async function probeLive(
	base: string,
	{ cookie, fetchImpl = fetch, limitMs = LIVE_PROBE_MS }: LiveProbeOptions = {}
): Promise<LiveProbe> {
	const headers: Record<string, string> = {
		accept: EVENT_STREAM,
		"user-agent": "hype-route-crawler/1",
	};
	if (cookie) {
		headers.cookie = cookie;
	}
	const startedAt = performance.now();
	// The time limit covers the connect only: aborting the request later
	// would also end the body and read as a cut stream.
	const connect = new AbortController();
	const connectTimer = setTimeout(() => connect.abort(), limitMs);
	try {
		const response = await fetchImpl(new URL(LIVE_PATH, base), {
			headers,
			redirect: "manual",
			signal: connect.signal,
		});
		clearTimeout(connectTimer);
		const contentType = response.headers.get("content-type") ?? "";
		const read =
			response.status === 200
				? await readLive(response, startedAt, limitMs)
				: { ended: true, frames: [] };
		if (response.status !== 200) {
			await response.body?.cancel().catch(() => undefined);
		}
		return judgeLive(response.status, contentType, read);
	} catch (error) {
		clearTimeout(connectTimer);
		return {
			contentType: "",
			error: error instanceof Error ? error.name : "error",
			heartbeatMs: null,
			readyMs: null,
			status: 0,
			verdict: "unreachable",
		};
	}
}
