// Presence read from the live server state (§5.4, docs/game/SERVER-STATUS.md).
// Plugin snapshots now come every 5 minutes instead of 60 s, so the players a
// live document lists (server up per A2S, list kept current by
// `server.player` events) refresh their open sessions' `lastSeenAt` once a
// minute here, before the sweep closes sessions silent for 10 min. MOTD
// tokens (2 min) and the trust check of supersession (3 min) keep working for
// idle players. Corroboration reads the reported counts from here too.
import {
	GamePresenceModel,
	GameServerModel,
	ServerLiveModel,
	ServerStatModel,
} from "@hype/db";

import { liveRowsOf } from "../../servers/live-state/read";
import { pluginListFresh } from "../../servers/live-state/state";
import { loadLive } from "../../servers/live-state/store";

import type { ObjectId } from "./types";

/** Sessions refreshed less than this ago are left alone (fewer writes). */
const REFRESH_AFTER_MS = 30_000;
/** Reported player counts within this of an event's time corroborate it. */
const REPORTED_WINDOW_MS = 10 * 60_000;

/**
 * Refresh `lastSeenAt` of the open sessions of every player listed by the
 * plugin on a server that is up. Returns the number of sessions refreshed.
 */
export async function refreshListedPresence(now = new Date()): Promise<number> {
	const servers = await GameServerModel.find({ enabled: true })
		.select({ _id: 1 })
		.lean();
	const docs = await loadLive(servers.map((s) => s._id));
	let refreshed = 0;
	for (const row of liveRowsOf(docs.values(), now)) {
		const doc = docs.get(String(row.serverId));
		if (!(doc && pluginListFresh(doc, now))) {
			continue; // A2S names only: no SteamIDs to vouch for
		}
		const steamIds = row.playerList.flatMap((p) =>
			p.steamId ? [p.steamId] : []
		);
		if (steamIds.length === 0) {
			continue;
		}
		// biome-ignore lint/performance/noAwaitInLoops: one small update per live server
		const res = await GamePresenceModel.updateMany(
			{
				endedAt: null,
				lastSeenAt: { $lt: new Date(now.getTime() - REFRESH_AFTER_MS) },
				serverId: row.serverId,
				steamId: { $in: steamIds },
			},
			{ $set: { lastSeenAt: now } }
		);
		refreshed += res.modifiedCount;
	}
	return refreshed;
}

/**
 * Player count the server reported around `at`: `server_stat` samples ±10 min
 * of `at` (a replayed outage snapshot raises its own slot, so a backlog is
 * judged by the count of its time) and the live count if `at` is that recent,
 * else the live count however old (never 0 for a server that reported
 * players before), at least `batchPlayers` (snapshots in the same batch).
 */
export async function reportedPlayers(
	serverId: ObjectId,
	at: Date,
	now: Date,
	batchPlayers = 0
): Promise<number> {
	const near = await ServerStatModel.find({
		date: {
			$gte: new Date(at.getTime() - REPORTED_WINDOW_MS),
			$lte: new Date(at.getTime() + REPORTED_WINDOW_MS),
		},
		serverId,
	})
		.select("bots players")
		.limit(20)
		.lean();
	const live = await ServerLiveModel.findOne(
		{ serverId },
		{ players: 1 }
	).lean();
	const liveNear = Math.abs(now.getTime() - at.getTime()) <= REPORTED_WINDOW_MS;
	let reported = Math.max(
		0,
		...near.map((p) => (p.players ?? 0) - (p.bots ?? 0)),
		liveNear ? (live?.players ?? 0) : 0
	);
	if (near.length === 0 && !liveNear) {
		reported = live?.players ?? 0;
	}
	return Math.max(reported, batchPlayers);
}
