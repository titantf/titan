/**
 * The server queue on the website (#510), the parts without a page: which
 * servers a playlist queues for, the lines the bar shows and the news a
 * change brings. Pure (bun-tested).
 */
import type { ServerQueueState } from "@hype/contracts/server-queue";

/** Time to say "Not now" before the site connects by itself. */
export const CONNECT_AFTER_MS = 8000;
/** How often an open page asks. */
export const CHECK_EVERY_MS = 5000;

/** In the queue or on the way: the page keeps asking. */
export const isQueued = (state: ServerQueueState | null | undefined): boolean =>
	state?.state === "waiting" || state?.state === "matched";

/** What picking a server takes of a row in the website's list. */
interface Row {
	ping: { grade?: string; state: string };
	server: { serverId: string };
}

const isFar = (row: Row) =>
	row.ping.state === "ok" && row.ping.grade === "high";

/**
 * The servers a player queues for: the playlist's, without the ones with a
 * high ping for them. When every server is far away, all of them.
 */
export function queueServerIds(rows: readonly Row[]): string[] {
	const near = rows.filter((row) => !isFar(row));
	return (near.length > 0 ? near : rows).map((row) => row.server.serverId);
}

/** 83 s → "1:23". */
export function clock(ms: number): string {
	const seconds = Math.max(0, Math.floor(ms / 1000));
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** What a waiting player waits for. */
export function waitingLine(
	state: Pick<ServerQueueState, "needed" | "waitingFor">
): string {
	if (state.waitingFor === "server") {
		return "Waiting for a server to come back";
	}
	if (state.waitingFor === "seat") {
		return "Every server is full. You get the next free place";
	}
	return state.needed === 1
		? "1 more player to start"
		: `${state.needed} more players to start`;
}

/** Where the search stands, on the playlist's card: the wait, then the server. */
export function searchLines(
	state: Pick<
		ServerQueueState,
		"joinedAt" | "match" | "needed" | "state" | "waitingFor"
	>,
	now: number
): { found: boolean; line: string; title: string } {
	if (state.state === "matched" && state.match) {
		return {
			found: true,
			line: `${state.match.server}, ${state.match.map}`,
			title: "Match found",
		};
	}
	const waited = now - new Date(state.joinedAt ?? now).getTime();
	return {
		found: false,
		line: waitingLine(state),
		title: `Searching ${clock(waited)}`,
	};
}

export interface QueueNews {
	description: string;
	title: string;
}

/** What to tell the player when the answer changed; null: nothing. */
export function queueNews(
	before: ServerQueueState | undefined,
	state: ServerQueueState
): QueueNews | null {
	if (state.state === "expired" && state.match) {
		return {
			description: "You did not join in time. Join the queue to try again.",
			title: `Your place on ${state.match.server} is free again`,
		};
	}
	if (state.state === "arrived" && state.match && !isQueued(before)) {
		return {
			description: "There is a game on, so there is nothing to wait for.",
			title: `You are on ${state.match.server} already`,
		};
	}
	if (
		before?.match &&
		before.state === "matched" &&
		isQueued(state) &&
		state.match?.id !== before.match.id
	) {
		return {
			description: state.match
				? `You go to ${state.match.server} instead.`
				: "You are back in the queue, at your old place.",
			title: `${before.match.server} went down or filled up`,
		};
	}
	return null;
}
