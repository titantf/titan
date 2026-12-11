// Player-list rules of the live document (pure). Each plugin row carries the
// order key of its last write and each departure leaves a tombstone, so a
// late (older) event never undoes a newer one, and a reconcile snapshot only
// removes rows it is newer than.
import { SERVER_LIVE_MAX_PLAYERS, SERVER_LIVE_MAX_TOMBSTONES } from "@hype/db";

import { isNewer } from "./state";
import type { LivePlayerRow, LiveState, SnapshotInput, Stamp } from "./types";

export interface PlayerChange {
	action: "join" | "update" | "leave";
	class: number;
	name: string;
	score: number;
	steamId: string;
	team: number;
}

const tombstoneOf = (doc: LiveState, steamId: string) =>
	doc.left.find((t) => t.steamId === steamId);

/**
 * Drop A2S rows before the plugin writes the list. False when the A2S list
 * (or an offline reset) is newer than `mark`: the plugin write is skipped.
 */
function takeOverFromA2s(doc: LiveState, mark: Stamp): boolean {
	if (doc.stamps.list?.source !== "a2s") {
		return true;
	}
	if (!isNewer(doc.stamps.list, mark)) {
		return false;
	}
	doc.playerList = doc.playerList.filter((p) => p.steamId !== "");
	return true;
}

function remember(doc: LiveState, steamId: string, stamp: Stamp) {
	const others = doc.left.filter((t) => t.steamId !== steamId);
	others.push({ stamp, steamId });
	doc.left = others
		.sort(
			(a, b) => new Date(b.stamp.at).getTime() - new Date(a.stamp.at).getTime()
		)
		.slice(0, SERVER_LIVE_MAX_TOMBSTONES);
}

/** Plugin rows decide `players` when the event is newer than the last count. */
function countPlayers(doc: LiveState, mark: Stamp) {
	if (isNewer(doc.stamps.counts, mark)) {
		doc.players = doc.playerList.length;
		doc.stamps.counts = mark;
	}
}

/** `server.player`: join, team/class update or leave of one player. */
export function applyPlayerChange(
	doc: LiveState,
	change: PlayerChange,
	mark: Stamp
): boolean {
	if (!takeOverFromA2s(doc, mark)) {
		return false;
	}
	const tomb = tombstoneOf(doc, change.steamId);
	const row = doc.playerList.find((p) => p.steamId === change.steamId);
	if (
		(tomb && !isNewer(tomb.stamp, mark)) ||
		(row && !isNewer(row.stamp, mark))
	) {
		return false; // a newer event of this player was already applied
	}
	if (change.action === "leave") {
		doc.playerList = doc.playerList.filter((p) => p !== row);
		remember(doc, change.steamId, mark);
	} else if (row) {
		row.name = change.name || row.name;
		row.team = change.team;
		row.class = change.class;
		row.score = change.score;
		row.stamp = mark;
	} else if (doc.playerList.length < SERVER_LIVE_MAX_PLAYERS) {
		// `update` without a known row = its join was lost: list it now.
		doc.playerList.push({
			class: change.class,
			joinedAt: mark.at,
			name: change.name,
			score: change.score,
			steamId: change.steamId,
			stamp: mark,
			team: change.team,
		});
		doc.left = doc.left.filter((t) => t.steamId !== change.steamId);
	}
	if (isNewer(doc.stamps.list, mark)) {
		doc.stamps.list = mark;
	}
	countPlayers(doc, mark);
	return true;
}

type SnapshotPlayer = SnapshotInput["playerList"][number];

/** Refresh a row from a snapshot taken at `mark`, unless a newer event wrote it. */
function refreshRow(row: LivePlayerRow, p: SnapshotPlayer, mark: Stamp) {
	if (!isNewer(row.stamp, mark)) {
		return;
	}
	row.class = p.class;
	row.team = p.team;
	row.name = p.name || row.name;
	row.score = p.score ?? row.score;
	row.stamp = mark;
}

/** A row for a player the snapshot lists but the document missed (a lost join). */
const snapshotRow = (p: SnapshotPlayer, mark: Stamp): LivePlayerRow => ({
	class: p.class,
	joinedAt: new Date(new Date(mark.at).getTime() - p.sessionTime * 1000),
	name: p.name ?? "",
	score: p.score ?? 0,
	stamp: mark,
	steamId: p.steamId,
	team: p.team,
});

/**
 * Full list of a snapshot taken at `mark`: rows it lists are refreshed
 * (unless a newer event wrote them, or the player left after it), rows it
 * does not list are removed when the snapshot is newer than them (a missed
 * leave), and rows written after it are kept.
 */
export function reconcilePlayers(
	doc: LiveState,
	list: SnapshotInput["playerList"],
	mark: Stamp
): boolean {
	if (!takeOverFromA2s(doc, mark)) {
		return false;
	}
	const listed = new Set(list.map((p) => p.steamId));
	// Kept when still listed, or written after the snapshot was taken.
	const next = doc.playerList.filter(
		(row) => listed.has(row.steamId) || !isNewer(row.stamp, mark)
	);
	for (const p of list) {
		const tomb = tombstoneOf(doc, p.steamId);
		if (tomb && !isNewer(tomb.stamp, mark)) {
			continue; // left after the snapshot was taken
		}
		const row = next.find((r) => r.steamId === p.steamId);
		if (row) {
			refreshRow(row, p, mark);
		} else if (next.length < SERVER_LIVE_MAX_PLAYERS) {
			next.push(snapshotRow(p, mark));
		}
	}
	doc.playerList = next;
	if (isNewer(doc.stamps.list, mark)) {
		doc.stamps.list = mark;
	}
	return true;
}
