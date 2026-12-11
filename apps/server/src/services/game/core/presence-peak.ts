// Peak presence of a server over a time window (ARCHITECTURE.md §5.4), the
// server's own head-count for checks that must not trust the plugin's count
// alone (team mission goals scale with the peak humans of the run).
import { GamePresenceModel } from "@hype/db";

import type { ClientSession, ObjectId } from "./types";

/** Sessions read for one window; a busier window gives a lower (safe) peak. */
const MAX_SESSIONS = 5000;

interface Interval {
	end: number;
	start: number;
}

/** Merge the overlapping sessions of one player so a reconnect never counts twice. */
function mergeIntervals(intervals: Interval[]): Interval[] {
	const sorted = [...intervals].sort((a, b) => a.start - b.start);
	const merged: Interval[] = [];
	for (const next of sorted) {
		const last = merged.at(-1);
		if (last && next.start <= last.end) {
			last.end = Math.max(last.end, next.end);
		} else {
			merged.push({ ...next });
		}
	}
	return merged;
}

/**
 * Most distinct players with a session on `serverId` at the same time between
 * `from` and `to`. Conservative, unlike `countSessionsAt` (which errs towards
 * more players for the minimum head-count): a session counts from its start
 * plus `settleSeconds` (time to load in and pick a team; a shorter session
 * never counts) to its recorded end, a provisional sweep end is taken as is
 * (the player was last seen then) and no grace is added, so the peak never
 * exceeds the players who were really connected. Spectators count: callers
 * subtract their own slack.
 */
export async function peakSessionsBetween(
	serverId: ObjectId,
	from: Date,
	to: Date,
	options: { session?: ClientSession; settleSeconds?: number } = {}
): Promise<number> {
	const { session, settleSeconds = 0 } = options;
	const settleMs = settleSeconds * 1000;
	const start = from.getTime();
	const end = Math.max(start, to.getTime());
	const docs = await GamePresenceModel.find(
		{
			$or: [{ endedAt: null }, { endedAt: { $gt: new Date(start) } }],
			serverId,
			startedAt: { $lte: new Date(end - settleMs) },
		},
		{ endedAt: 1, startedAt: 1, steamId: 1 },
		session ? { session } : {}
	)
		.limit(MAX_SESSIONS)
		.lean<{ endedAt?: Date | null; startedAt: Date; steamId: string }[]>();
	const byPlayer = new Map<string, Interval[]>();
	for (const d of docs) {
		const interval = {
			end: d.endedAt ? Math.min(d.endedAt.getTime(), end + 1) : end + 1,
			start: Math.max(d.startedAt.getTime() + settleMs, start),
		};
		if (interval.end <= interval.start) {
			continue;
		}
		const list = byPlayer.get(d.steamId) ?? [];
		list.push(interval);
		byPlayer.set(d.steamId, list);
	}
	// Sweep: at the same instant an end is applied before a start.
	const edges: [number, number][] = [];
	for (const intervals of byPlayer.values()) {
		for (const i of mergeIntervals(intervals)) {
			edges.push([i.start, 1], [i.end, -1]);
		}
	}
	edges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
	let open = 0;
	let peak = 0;
	for (const [, delta] of edges) {
		open += delta;
		peak = Math.max(peak, open);
	}
	return peak;
}
