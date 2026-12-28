// Reader side of the live server state: the live documents of servers that
// are up, in the shape the heartbeat-ping readers used (so every reader kept
// its output), plus the player list.
import { GameServerModel, type mongoose } from "@hype/db";

import { a2sFresh, isLive, pluginListComplete, pollerActive } from "./state";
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
	mapSince: Date | null;
	mission: string;
	nextMap: string | null;
	playerList: LivePlayerRow[];
	/** People only: bots and clients still connecting are not in it. */
	players: number;
	pluginVersion: string;
	/** Last free slots kept for Titan+ and staff (0 = none). */
	reserved: number;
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
		mapSince: doc.mapSince ? new Date(doc.mapSince) : null,
		mission: doc.mission,
		nextMap: doc.nextMap,
		playerList: doc.playerList,
		players: doc.players,
		pluginVersion: doc.pluginVersion,
		reserved: doc.reserved ?? 0,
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

/**
 * Who a server itself says is on it now. `complete`: nobody else is, so
 * someone missing here has left, whatever an old session says. Not complete:
 * the server is up but its player list is missing, late or only partly known
 * (or nothing is known about the server at all).
 */
export function ownSteamIds(
	doc: LiveState,
	now = new Date()
): { complete: boolean; steamIds: string[] } {
	if (!isLive(doc, now)) {
		// Down for the poller means nobody plays there. Without a running
		// poller a silent plugin proves nothing.
		return { complete: pollerActive(doc, now), steamIds: [] };
	}
	const steamIds = doc.playerList.map((p) => p.steamId).filter(Boolean);
	// A2S counts everyone, listed or not: zero needs no list.
	const empty =
		steamIds.length === 0 &&
		doc.players === 0 &&
		doc.connecting === 0 &&
		a2sFresh(doc, now);
	return { complete: empty || pluginListComplete(doc, now), steamIds };
}

/**
 * Whether the server at this address is offline in the server list. False for
 * an unknown address, and without a running poller: a silent plugin proves
 * nothing.
 */
export async function isDownAt(
	address: string,
	now = new Date()
): Promise<boolean> {
	const server = await GameServerModel.findOne({ address })
		.select("_id")
		.lean();
	const [doc] = server ? (await loadLive([server._id])).values() : [];
	return doc !== undefined && pollerActive(doc, now) && !isLive(doc, now);
}

/** Who is in game, by SteamID64. */
export interface LiveCrowd {
	/** The ones the game marks AFK (#200). */
	away: Set<string>;
	ids: Set<string>;
}

/** Players listed on servers that are up (the plugin's player lists). */
export async function liveCrowd(
	now = new Date(),
	serverIds?: ObjectId[]
): Promise<LiveCrowd> {
	const rows = await liveRows(now, serverIds);
	const players = rows.flatMap((r) => r.playerList.filter((p) => p.steamId));
	return {
		away: new Set(players.filter((p) => p.afk).map((p) => p.steamId)),
		ids: new Set(players.map((p) => p.steamId)),
	};
}
