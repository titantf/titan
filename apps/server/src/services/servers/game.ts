// Game-server plugin API: everything the SourceMod plugin used to write into
// MySQL directly (heartbeat snapshots, now into ServerLive; connect, disconnect, mostactive,
// heartbeat_seed) or poll (rcon, news, updates). Authenticated per server
// with a random Bearer token whose sha256 is stored on GameServer.apiKeyHash
// (./tokens.ts).
import { hoursPlayed } from "@hype/contracts/achievements";
import { SERVER_MESSAGE_MAX_AGE_MS } from "@hype/contracts/server-messages";
import {
	isSecretRcon,
	redactRcon,
	redactRconOutput,
} from "@hype/contracts/staff-rcon";
import {
	GAME_VERSION_KEY,
	GameVersionModel,
	HeartbeatSeedModel,
	type mongoose,
	ProfileModel,
	RconCommandModel,
	ServerConnectModel,
	ServerDisconnectModel,
	ServerPlaytimeModel,
} from "@hype/db";
import { recordTitan3Activity } from "@hype/db/lib/member-numbers";
import { tryToSteamId64 } from "@hype/db/lib/steamid";

import { tierStepsSoon } from "../achievements/sync-soon";
import { showRconAnswer } from "./console/answer";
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
	/** Entity slots in use, their peak since the last snapshot and the limit (#410). */
	entities?: { count: number; limit: number; peak: number };
	gameVersion: string;
	/** Real players who are not in `players` (#1950); older plugins omit it. */
	hidden?: number;
	hostname: string;
	/** How the process before this one ended (unix seconds; #412). */
	lastExit?: { at: number; clean: boolean };
	locked: boolean;
	map: string;
	mission: string;
	playerList: {
		/** AFK right now (#200); older plugins omit it. */
		afk?: boolean;
		class: number;
		name?: string;
		score?: number;
		sessionTime: number;
		steamId: string;
		team: number;
	}[];
	players: number;
	pluginVersion: string;
	/** Last free slots kept for Titan+ and staff (#1479); older plugins omit it. */
	reserved?: number;
	slots: number;
	smVersion: string;
	status: string;
	totalWaves: number;
	/** Seconds the server process has run. */
	uptimeS?: number;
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
	// A game on a Titan server: the player's first Titan 3 activity (#967).
	const userId = users.get(steamId);
	if (userId) {
		await recordTitan3Activity(userId, now).catch(() => null);
	}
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
	if (!doc) {
		return null;
	}
	tierStepsSoon(users.get(steamId), [
		{
			achievement: "overtime",
			after: hoursPlayed(doc.total),
			before: hoursPlayed(doc.total - total),
		},
	]);
	return { total: doc.total };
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

/** `issuerJob` of the automated in-game broadcasts (restock, casino wins). */
export const BROADCAST_JOB = "website_job";

/**
 * A broadcast nobody claimed within this long is stale: it is never handed
 * out, and `expireStaleBroadcasts` deletes it (#826). Staff commands keep the
 * 30-day retention, so they still run when an offline server comes back.
 */
export const BROADCAST_MAX_AGE_MS = 30 * 60 * 1000;

/** `issuerJob` of a staff message to many servers (./console/server-messages). */
export const STAFF_MESSAGE_JOB = "staff_message";

/** Lines for the players of the moment: how long each kind may wait. */
const MAX_AGE_MS: Readonly<Record<string, number>> = {
	[BROADCAST_JOB]: BROADCAST_MAX_AGE_MS,
	[STAFF_MESSAGE_JOB]: SERVER_MESSAGE_MAX_AGE_MS,
};
const freshFrom = (now: Date, maxAgeMs: number) =>
	new Date(now.getTime() - maxAgeMs);

/**
 * No console output stored yet. Rows queued outside the API may carry `""`
 * instead of `null`, and their ack must still be accepted (#826).
 */
export const UNANSWERED = { $in: [null, ""] };

const CHAT_COMMAND = "sm_ga_chat ";
/** The game's longest command is 511 bytes. */
const MAX_COMMAND_BYTES = 511;

/**
 * The game splits a command into at most 64 words, and a `{` and a `}` count as
 * one each: a chat line with a colour for each letter has more, and each one put
 * a warning in the server log (#5303). In quotes the line is one word, and the
 * plugin takes them off.
 */
export function quoteChatLine(command: string) {
	const quoted = `${CHAT_COMMAND}"${command.slice(CHAT_COMMAND.length)}"`;
	const fits =
		command.startsWith(CHAT_COMMAND) &&
		command.includes("{") &&
		!command.includes('"') &&
		Buffer.byteLength(quoted) <= MAX_COMMAND_BYTES;
	return fits ? quoted : command;
}

/**
 * Commands queued for this server and not yet picked up. Each command is
 * claimed atomically (issued: false → true) so two concurrent polls never
 * execute the same command twice. Stale broadcasts are skipped.
 */
export async function claimRconCommands(
	serverId: ObjectId,
	limit = 10,
	now = new Date()
) {
	const mayRun = [
		{ issuerJob: { $nin: Object.keys(MAX_AGE_MS) } },
		...Object.entries(MAX_AGE_MS).map(([issuerJob, maxAgeMs]) => ({
			createdAt: { $gte: freshFrom(now, maxAgeMs) },
			issuerJob,
		})),
	];
	const claimed: { command: string; id: string }[] = [];
	for (let i = 0; i < limit; i += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: sequential atomic claims
		const doc = await RconCommandModel.findOneAndUpdate(
			{
				$or: mayRun,
				issued: false,
				serverId,
			},
			{ $set: { issued: true, issuedAt: now } },
			{ returnDocument: "after", sort: { createdAt: 1, _id: 1 } }
		).lean();
		if (!doc) {
			break;
		}
		claimed.push({
			command: quoteChatLine(doc.command),
			id: String(doc._id),
		});
		// The server has it now: a password in it is not kept any longer.
		if (isSecretRcon(doc.command)) {
			await RconCommandModel.updateOne(
				{ _id: doc._id },
				{ $set: { command: redactRcon(doc.command) } }
			);
		}
	}
	return claimed;
}

/** Delete broadcasts and staff messages never claimed in time. Returns how many. */
export async function expireStaleBroadcasts(now = new Date()) {
	const res = await RconCommandModel.deleteMany({
		$or: Object.entries(MAX_AGE_MS).map(([issuerJob, maxAgeMs]) => ({
			createdAt: { $lt: freshFrom(now, maxAgeMs) },
			issuerJob,
		})),
		issued: false,
	});
	return res.deletedCount;
}

/**
 * Store the console output of a claimed command (only by the owning server,
 * once). Matched, not modified, counts: an empty output written over `""`
 * changes nothing and is still a valid ack.
 */
export async function ackRconCommand(
	serverId: ObjectId,
	commandId: string,
	response: string
) {
	const res = await RconCommandModel.updateOne(
		{ _id: commandId, issued: true, response: UNANSWERED, serverId },
		{ $set: { response: redactRconOutput(response) } }
	);
	const answered = res.matchedCount === 1;
	if (answered) {
		await showRconAnswer(serverId, commandId, response);
	}
	return answered;
}

/** Queue a command (staff or automated job). */
export async function queueRconCommand(input: {
	command: string;
	/** Its id, when the caller wrote it down before (#1894). */
	id?: ObjectId;
	issuerJob?: string;
	issuerSteamId?: string | null;
	issuerUserId?: ObjectId | string | null;
	serverId: ObjectId | string;
}) {
	const doc = await RconCommandModel.create({
		...(input.id ? { _id: input.id } : {}),
		command: input.command,
		issuerJob: input.issuerJob,
		issuerSteamId: input.issuerSteamId ?? undefined,
		issuerUserId: input.issuerUserId ?? undefined,
		serverId: input.serverId,
	});
	return doc;
}

/* --------------------------------- version -------------------------------- */

export async function getGameVersion() {
	const doc = await GameVersionModel.findOne({ key: GAME_VERSION_KEY }).lean();
	return {
		build: doc?.build ?? 0,
		buildName: doc?.buildName ?? "",
		commit: doc?.commit ?? "",
		major: doc?.major ?? 0,
		minor: doc?.minor ?? 0,
		releasedAt: doc?.releasedAt ?? null,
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
		/** When the build was released; left out, the stored date stays. */
		releasedAt?: Date;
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
