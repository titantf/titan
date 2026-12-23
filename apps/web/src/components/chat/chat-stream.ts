// Pure helpers of the live chat stream (`GET /api/chat/stream`, Server-Sent
// Events): the stream URL, when to fall back to polling, who is typing and
// the live player list. The hook that owns the EventSource is
// use-chat-stream.ts.
import type { ChatAuthor, ChatPresence } from "@hype/contracts/chat";
import { CHAT_TYPING_VISIBLE_SECONDS } from "@hype/contracts/chat-limits";

/** Connection state shown in the channel header. */
export type StreamStatus = "connecting" | "live" | "fallback";

/**
 * Failed connects in a row (no `ready` event in between) before the channel
 * falls back to polling. The browser retries by itself in between.
 */
export const STREAM_FAILURES_BEFORE_FALLBACK = 3;
/** While polling as a fallback, try the stream again this often. */
export const STREAM_RETRY_AFTER_FALLBACK_MS = 60_000;
/**
 * No event, not even the 15 s `ping`, for this long: the connection died
 * without closing (sleep, a network switch, a proxy that dropped it) and the
 * browser will not notice by itself.
 */
export const STREAM_IDLE_MS = 45_000;
/** How often the open stream checks that it still hears the server. */
export const STREAM_CHECK_MS = 5000;
/**
 * A check that comes this much later than planned means the device slept
 * (timers stop during sleep): the connection is not trusted any more.
 */
export const STREAM_WAKE_GAP_MS = 20_000;

/**
 * Whether an open stream must be replaced: nothing heard for too long, or
 * the device slept between two checks (`lastCheck`, null when unknown).
 */
export function streamStale(
	lastEvent: number,
	lastCheck: number | null,
	now: number
): boolean {
	if (now - lastEvent > STREAM_IDLE_MS) {
		return true;
	}
	return lastCheck !== null && now - lastCheck > STREAM_WAKE_GAP_MS;
}

/** URL of the stream of `channel`, continuing from cursor `live` if known. */
export function streamUrl(channel: string, live: string | null): string {
	const query = new URLSearchParams({ channel });
	if (live) {
		query.set("live", live);
	}
	return `/api/chat/stream?${query}`;
}

/** The JSON `data:` of a stream event, or null when it is not valid JSON. */
export function parseData<T>(raw: unknown): T | null {
	if (typeof raw !== "string") {
		return null;
	}
	try {
		return JSON.parse(raw) as T;
	} catch {
		return null;
	}
}

/** A failed connect: the next status and whether to stop the EventSource. */
export function afterFailure(failures: number): {
	fallback: boolean;
	status: StreamStatus;
} {
	const fallback = failures >= STREAM_FAILURES_BEFORE_FALLBACK;
	return { fallback, status: fallback ? "fallback" : "connecting" };
}

/** Someone typing, shown until `until` (ms since epoch). */
export interface Typist {
	name: string;
	steamId: string;
	until: number;
}

/** Typists still showing at `now`. */
export const liveTypists = (list: Typist[], now: number): Typist[] =>
	list.filter((t) => t.until > now);

/**
 * Add or refresh a typist. The viewer's own signal (echoed back by the
 * stream, also from another tab) is ignored.
 */
export function addTypist(
	list: Typist[],
	typist: { name: string; steamId: string },
	now: number,
	selfSteamId: string | null | undefined
): Typist[] {
	const rest = liveTypists(list, now).filter(
		(t) => t.steamId !== typist.steamId
	);
	if (typist.steamId === selfSteamId) {
		return rest;
	}
	return [
		...rest,
		{ ...typist, until: now + CHAT_TYPING_VISIBLE_SECONDS * 1000 },
	];
}

/** Drop a typist, e.g. when their message arrives. */
export const dropTypist = (list: Typist[], steamId: string): Typist[] =>
	list.some((t) => t.steamId === steamId)
		? list.filter((t) => t.steamId !== steamId)
		: list;

/** "Ana is typing…", "Ana and Bo are typing…", "Ana, Bo and 2 others are typing…". */
export function typingLabel(list: Typist[]): string | null {
	const names = list.map((t) => t.name);
	if (names.length === 0) {
		return null;
	}
	if (names.length === 1) {
		return `${names[0]} is typing…`;
	}
	if (names.length === 2) {
		return `${names[0]} and ${names[1]} are typing…`;
	}
	const others = names.length - 2;
	return `${names[0]}, ${names[1]} and ${others} ${others === 1 ? "other" : "others"} are typing…`;
}

/**
 * The member list after a join or leave line. In Global (`global`) leaving a
 * server is not leaving: the player may still be on the website, so only the
 * next member list from the server takes them out. A hop and a combined line
 * ("5 players joined") do not say who is here: that member list does.
 */
export function applyPresence(
	players: ChatAuthor[],
	ev: Pick<ChatPresence, "author" | "count" | "kind">,
	global = false
): ChatAuthor[] {
	if (ev.kind === "hop" || ev.count) {
		return players;
	}
	const { steamId } = ev.author;
	const present = players.some((p) => p.steamId === steamId);
	if (ev.kind === "join") {
		return present ? players : [...players, ev.author];
	}
	return present && !global
		? players.filter((p) => p.steamId !== steamId)
		: players;
}

/** The later of two message ids (Mongo ObjectIds: same length, hex). */
export function laterId(a: string | null, b: string): string {
	return a !== null && a.length === b.length && a > b ? a : b;
}
