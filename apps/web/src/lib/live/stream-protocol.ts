/**
 * Pure helpers of the live stream (`GET /api/live`, Server-Sent Events):
 * the URL, reading event data and when to retry or fall back to polling.
 * The EventSource owner is `connection.ts`.
 */
import {
	isLiveTopic,
	type LiveHint,
	type LiveScope,
	type LiveStreamEvents,
} from "@hype/contracts/live";

export const LIVE_STREAM_PATH = "/api/live";

/**
 * Failed connects in a row (no `ready` in between) before queries fall back
 * to polling. The browser retries by itself in between.
 */
export const STREAM_FAILURES_BEFORE_FALLBACK = 3;
/** While polling as a fallback, try the stream again about this often. */
export const STREAM_RETRY_AFTER_FALLBACK_MS = 60_000;
/**
 * First wait before reopening a stream the browser gave up on; doubles per
 * failure until the fallback takes over.
 */
export const STREAM_RETRY_BASE_MS = 1000;

/**
 * URL of the stream. `presence=1` asks the server to mark the signed-in
 * user present on the web for as long as the stream is open, which is why
 * the presence heartbeat stops while it is (`presence-throttle.ts`).
 * `cursor` is the last event id seen: a new EventSource cannot send
 * `Last-Event-ID` itself, so a stream opened again (after a fallback, or by
 * the tab that took over) passes it as `live`. The first stream of a page
 * has none and passes `age` instead, how long ago the page began to load (in
 * ms): the server then says what changed since, and the page does not have to
 * read everything a second time (#2535).
 */
export function liveStreamUrl(
	cursor: string | null,
	age: number | null = null
): string {
	const query = new URLSearchParams({ presence: "1" });
	if (cursor) {
		query.set("live", cursor);
	} else if (age !== null) {
		query.set("age", String(age));
	}
	return `${LIVE_STREAM_PATH}?${query}`;
}

const parseJson = (raw: unknown): unknown => {
	if (typeof raw !== "string") {
		return null;
	}
	try {
		return JSON.parse(raw) as unknown;
	} catch {
		return null;
	}
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const SCOPES: readonly LiveScope[] = ["public", "own", "admin"];
const isScope = (value: unknown): value is LiveScope =>
	SCOPES.includes(value as LiveScope);

/**
 * The hints of a `hints` event. Hints of topics this client does not know
 * (a newer server) and malformed entries are dropped.
 */
export function parseHints(raw: unknown): LiveHint[] | null {
	const data = parseJson(raw);
	if (!(isRecord(data) && Array.isArray(data.hints))) {
		return null;
	}
	const hints: LiveHint[] = [];
	for (const entry of data.hints) {
		if (!(isRecord(entry) && typeof entry.topic === "string")) {
			continue;
		}
		if (!isLiveTopic(entry.topic)) {
			continue;
		}
		hints.push(
			typeof entry.id === "string"
				? { id: entry.id, topic: entry.topic }
				: { topic: entry.topic }
		);
	}
	return hints;
}

/** The data of a `ready` event, or null when malformed. */
export function parseReady(raw: unknown): LiveStreamEvents["ready"] | null {
	const data = parseJson(raw);
	if (
		!(
			isRecord(data) &&
			typeof data.live === "string" &&
			typeof data.resumed === "boolean" &&
			Array.isArray(data.scopes)
		)
	) {
		return null;
	}
	return {
		live: data.live,
		resumed: data.resumed,
		scopes: data.scopes.filter(isScope),
	};
}

/** An older page asks for everything again: the server looks no further back. */
export const STREAM_MAX_AGE_MS = 60_000;

/** The page's age as the server takes it, or null when it is too old. */
export function streamAge(ms: number): number | null {
	const age = Math.max(0, Math.ceil(ms));
	return age <= STREAM_MAX_AGE_MS ? age : null;
}

/** A failed connect: whether queries fall back to polling now. */
export const fallsBack = (failures: number): boolean =>
	failures >= STREAM_FAILURES_BEFORE_FALLBACK;

/**
 * Wait before opening the stream again after `failures` failed connects in
 * a row. Jittered (half to all of the step) so browsers that lost the
 * stream together (a deploy) do not all come back in the same second.
 * `random` is in [0, 1).
 */
export function retryDelay(failures: number, random: number): number {
	const step = fallsBack(failures)
		? STREAM_RETRY_AFTER_FALLBACK_MS
		: STREAM_RETRY_BASE_MS * 2 ** Math.max(failures - 1, 0);
	return Math.round(step / 2 + (step / 2) * random);
}
