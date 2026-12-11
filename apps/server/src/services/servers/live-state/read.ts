// Reader side of the live server state: the live documents of servers that
// are up, in the shape the heartbeat-ping readers used (so every reader kept
// its output), plus the player list.
import type { mongoose } from "@hype/db";

import { isLive } from "./state";
import { loadLive } from "./store";
import type { LivePlayerRow, LiveState } from "./types";

type ObjectId = mongoose.Types.ObjectId;

/** One live server, field for field what a heartbeat ping row held. */
export interface LiveRow {
	/** The live document id (stable per server; was the ping id). */
	_id: ObjectId;
	bots: number;
	connecting: number;
	currentWave: number;
	gameVersion: string;
	hostname: string;
	locked: boolean;
	map: string;
	mission: string;
	playerList: LivePlayerRow[];
	players: number;
	pluginVersion: string;
	revision: number;
	serverId: ObjectId;
	slots: number;
	smVersion: string;
	status: string;
	/** Last proof of life (A2S answer or plugin event). */
	time: Date;
	totalWaves: number;
	updatedAt: Date | null;
}

export function toLiveRow(doc: LiveState): LiveRow {
	return {
		_id: doc._id as ObjectId,
		bots: doc.bots,
		connecting: doc.connecting,
		currentWave: doc.currentWave,
		gameVersion: doc.gameVersion,
		hostname: doc.hostname,
		locked: doc.locked,
		map: doc.map,
		mission: doc.mission,
		playerList: doc.playerList,
		players: doc.players,
		pluginVersion: doc.pluginVersion,
		revision: doc.revision,
		serverId: doc.serverId,
		slots: doc.slots,
		smVersion: doc.smVersion,
		status: doc.status,
		time: new Date(doc.lastSeenAt ?? doc.plugin.at ?? doc.updatedAt ?? 0),
		totalWaves: doc.totalWaves,
		updatedAt: doc.updatedAt,
	};
}

/**
 * Rows of the documents that are up (see `isLive`), ordered like the legacy
 * browser query: players DESC, connecting DESC, hostname ASC, server id ASC.
 */
export function liveRowsOf(
	docs: Iterable<LiveState>,
	now = new Date()
): LiveRow[] {
	return [...docs]
		.filter((doc) => isLive(doc, now))
		.map(toLiveRow)
		.sort(
			(a, b) =>
				b.players - a.players ||
				b.connecting - a.connecting ||
				a.hostname.localeCompare(b.hostname) ||
				String(a.serverId).localeCompare(String(b.serverId))
		);
}

/** Servers that are up (all, or of `serverIds`), in legacy browser order. */
export async function liveRows(
	now = new Date(),
	serverIds?: ObjectId[]
): Promise<LiveRow[]> {
	return liveRowsOf((await loadLive(serverIds)).values(), now);
}

/** The live row of one server, or null when it is down or unknown. */
export async function liveRowOf(
	serverId: ObjectId,
	now = new Date()
): Promise<LiveRow | null> {
	const [row] = await liveRows(now, [serverId]);
	return row ?? null;
}

/** SteamIDs listed on servers that are up (the plugin's player lists). */
export async function liveSteamIds(
	now = new Date(),
	serverIds?: ObjectId[]
): Promise<Set<string>> {
	const rows = await liveRows(now, serverIds);
	return new Set(
		rows.flatMap((r) => r.playerList.map((p) => p.steamId).filter(Boolean))
	);
}
