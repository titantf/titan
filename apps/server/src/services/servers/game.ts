// Game-server plugin API: everything the SourceMod plugin used to write into
// MySQL directly (heartbeat snapshots, now into ServerLive; connect, disconnect, mostactive,
// heartbeat_seed) or poll (rcon, news, updates). Authenticated per server
// with a random Bearer token whose sha256 is stored on GameServer.apiKeyHash
// (./tokens.ts).
import type { mongoose } from "@hype/db";
import {
	GAME_VERSION_KEY,
	GameVersionModel,
	HeartbeatSeedModel,
	ProfileModel,
	RconCommandModel,
	ServerConnectModel,
	ServerDisconnectModel,
	ServerNewsModel,
	ServerPlaytimeModel,
} from "@hype/db";
import { tryToSteamId64 } from "@hype/db/lib/steamid";

import { applyLiveChange } from "./live-state/store";
import type { SnapshotInput, Stamp } from "./live-state/types";

type ObjectId = mongoose.Types.ObjectId;

export * from "./tokens";

/* ------------------------------ user lookups ------------------------------ */

async function userIdsBySteam(steamIds: string[]) {
	const profiles = await ProfileModel.find({ steamId: { $in: steamIds } })
		.select("steamId userId")
		.lean();
	return new Map(profiles.map((p) => [p.steamId, p.userId]));
}

const steam64 = (raw: string): string | null => tryToSteamId64(raw);

/* -------------------------------- heartbeat ------------------------------- */

export interface HeartbeatInput {
	bots: number;
	connecting: number;
	currentWave: number;
	gameVersion: string;
	hostname: string;
	locked: boolean;
	map: string;
	mission: string;
	playerList: {
		class: number;
		name?: string;
		score?: number;
		sessionTime: number;
		steamId: string;
		team: number;
	}[];
	players: number;
	pluginVersion: string;
	slots: number;
	smVersion: string;
	status: string;
	totalWaves: number;
}

/** A heartbeat as a snapshot: SteamIDs as 64-bit, unknown ids dropped. */
export function heartbeatSnapshot(input: HeartbeatInput): SnapshotInput {
	const playerList = input.playerList.flatMap((p) => {
		const steamId = steam64(p.steamId);
		return steamId ? [{ ...p, steamId }] : [];
	});
	return { ...input, playerList };
}

/** Order key of a write that is not an outbox event (legacy POST /heartbeat). */
export const routeStamp = (now: Date): Stamp => ({
	at: now,
	install: "",
	seq: 0,
	source: "plugin",
});

/**
 * Apply one heartbeat (full status snapshot) to the server's live document:
 * the reconcile of the event-based updates (fixes a missed join or leave).
 * No row per beat any more (legacy INSERT heartbeat_ping + heartbeat_players).
 * `pingId` is the live document id.
 */
export async function recordHeartbeat(
	serverId: ObjectId,
	input: HeartbeatInput,
	now = new Date(),
	stamp: Stamp = routeStamp(now)
) {
	const snapshot = heartbeatSnapshot(input);
	const { doc } = await applyLiveChange(
		serverId,
		{ kind: "snapshot", ...snapshot },
		stamp,
		now
	);
	return { pingId: String(doc._id), players: snapshot.playerList.length };
}

/* --------------------------- connect / disconnect ------------------------- */

interface ServerRef {
	_id: ObjectId;
	address: string;
}

export async function recordConnect(
	server: ServerRef,
	input: { hostname: string; map: string; steamId: string },
	now = new Date()
) {
	const steamId = steam64(input.steamId);
	if (!steamId) {
		return null;
	}
	const users = await userIdsBySteam([steamId]);
	const doc = await ServerConnectModel.create({
		createdAt: now,
		ip: server.address,
		map: input.map,
		server: input.hostname,
		serverId: server._id,
		steamId,
		userId: users.get(steamId),
	});
	// Presence (legacy: the plugin set user.status / serverip / lastplayed).
	await ProfileModel.updateOne(
		{ steamId },
		{
			$set: {
				lastPlayedAt: now,
				serverIp: server.address,
				status: input.hostname,
			},
		}
	);
	return String(doc._id);
}

export async function recordDisconnect(
	server: ServerRef,
	input: {
		hostname: string;
		map: string;
		name: string;
		reason: string;
		sessionTime: number;
		steamId: string;
	},
	now = new Date()
) {
	const steamId = steam64(input.steamId);
	if (!steamId) {
		return null;
	}
	const users = await userIdsBySteam([steamId]);
	const doc = await ServerDisconnectModel.create({
		createdAt: now,
		hostname: input.hostname,
		ip: server.address,
		map: input.map,
		name: input.name,
		reason: input.reason,
		server: input.hostname,
		serverId: server._id,
		sessionTime: input.sessionTime,
		steamId,
		userId: users.get(steamId),
	});
	await ProfileModel.updateOne(
		{ serverIp: server.address, steamId },
		{ $set: { lastPlayedAt: now, serverIp: "", status: "" } }
	);
	return String(doc._id);
}

/** Legacy `mostactive`: add seconds played (per team) for a player. */
export async function addPlaytime(input: {
	blu: number;
	red: number;
	spectator: number;
	steamId: string;
}) {
	const steamId = steam64(input.steamId);
	if (!steamId) {
		return null;
	}
	const users = await userIdsBySteam([steamId]);
	const total = input.red + input.blu + input.spectator;
	const doc = await ServerPlaytimeModel.findOneAndUpdate(
		{ steamId },
		{
			$inc: {
				blu: input.blu,
				red: input.red,
				spectator: input.spectator,
				total,
			},
			$setOnInsert: { userId: users.get(steamId) },
		},
		{ returnDocument: "after", upsert: true }
	).lean();
	return doc ? { total: doc.total } : null;
}

/* ---------------------------------- seeds --------------------------------- */

/** Seconds a player must wait between two seed requests (new: legacy had none). */
export const SEED_COOLDOWN_SECONDS = 600;

/** "Looking for players" request (legacy heartbeat_seed insert by the plugin). */
export async function createSeed(
	serverId: ObjectId,
	rawSteamId: string,
	now = new Date()
): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
	const steamId = steam64(rawSteamId);
	if (!steamId) {
		return { ok: false, reason: "INVALID_STEAMID" };
	}
	const recent = await HeartbeatSeedModel.exists({
		$or: [{ steamId }, { serverId }],
		createdAt: { $gt: new Date(now.getTime() - SEED_COOLDOWN_SECONDS * 1000) },
	});
	if (recent) {
		return { ok: false, reason: "COOLDOWN" };
	}
	const users = await userIdsBySteam([steamId]);
	const doc = await HeartbeatSeedModel.create({
		createdAt: now,
		serverId,
		steamId,
		userId: users.get(steamId),
	});
	return { id: String(doc._id), ok: true };
}

/* ---------------------------------- rcon ---------------------------------- */

/**
 * Commands queued for this server and not yet picked up. Each command is
 * claimed atomically (issued: false → true) so two concurrent polls never
 * execute the same command twice.
 */
export async function claimRconCommands(
	serverId: ObjectId,
	limit = 10,
	now = new Date()
) {
	const claimed: { command: string; id: string }[] = [];
	for (let i = 0; i < limit; i += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: sequential atomic claims
		const doc = await RconCommandModel.findOneAndUpdate(
			{ issued: false, serverId },
			{ $set: { issued: true, issuedAt: now } },
			{ returnDocument: "after", sort: { createdAt: 1, _id: 1 } }
		).lean();
		if (!doc) {
			break;
		}
		claimed.push({ command: doc.command, id: String(doc._id) });
	}
	return claimed;
}

/** Store the console output of a claimed command (only by the owning server). */
export async function ackRconCommand(
	serverId: ObjectId,
	commandId: string,
	response: string
) {
	const res = await RconCommandModel.updateOne(
		{ _id: commandId, issued: true, response: null, serverId },
		{ $set: { response } }
	);
	return res.modifiedCount === 1;
}

/** Queue a command (staff or automated job). */
export async function queueRconCommand(input: {
	command: string;
	issuerJob?: string;
	issuerSteamId?: string | null;
	issuerUserId?: ObjectId | string | null;
	serverId: ObjectId | string;
}) {
	const doc = await RconCommandModel.create({
		command: input.command,
		issuerJob: input.issuerJob,
		issuerSteamId: input.issuerSteamId ?? undefined,
		issuerUserId: input.issuerUserId ?? undefined,
		serverId: input.serverId,
	});
	return doc;
}

/* ------------------------------ news / version ---------------------------- */

/** News visible in-game right now (legacy: date <= now < expire). */
export function activeNews(now = new Date()) {
	return ServerNewsModel.find({
		endsAt: { $gt: now },
		startsAt: { $lte: now },
	})
		.sort({ startsAt: -1 })
		.select("title body link startsAt endsAt")
		.lean();
}

export async function getGameVersion() {
	const doc = await GameVersionModel.findOne({ key: GAME_VERSION_KEY }).lean();
	return {
		build: doc?.build ?? 0,
		buildName: doc?.buildName ?? "",
		commit: doc?.commit ?? "",
		major: doc?.major ?? 0,
		minor: doc?.minor ?? 0,
		required: doc?.required ?? false,
		revision: doc?.revision ?? 0,
		updatedAt: doc?.updatedAt ?? null,
		version: `${doc?.major ?? 0}.${doc?.minor ?? 0}.${doc?.revision ?? 0}.${doc?.build ?? 0}`,
	};
}

export async function setGameVersion(
	input: {
		build: number;
		buildName: string;
		commit: string;
		major: number;
		minor: number;
		required: boolean;
		revision: number;
	},
	updatedBy?: string | null
) {
	await GameVersionModel.updateOne(
		{ key: GAME_VERSION_KEY },
		{ $set: { ...input, updatedBy: updatedBy ?? undefined } },
		{ upsert: true }
	);
	return getGameVersion();
}
