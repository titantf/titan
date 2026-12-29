// Connection-scoped presence (ARCHITECTURE.md §5.4): the `GamePresence`
// session store. A player event is valid only inside a session of the calling
// install that covers `occurredAt`; sessions closed by the sweep are
// provisional: a late event after an outage extends them, one that happened just
// now opens them again, unless the player moved to another server. This module
// owns every session write (open, close, extend, reopen, refresh, sweep) and the reads of who is on a server; the event-time
// rules live in ./presence-checks.ts, the `session.start` admission in
// ./presence-admission.ts.
import { GamePresenceModel, ProfileModel } from "@hype/db";
import { LIMITS } from "@hype/game-contract";

import { shortLivedWrite } from "../../../lib/short-lived-write";
import type {
	ClientSession,
	GameServerCtx,
	InstallCtx,
	ObjectId,
} from "./types";

const PRESENCE_TTL_DAYS = 90;

/** An event stamped this long after its session ended still belongs to it. */
export const END_GRACE_MS = LIMITS.sessionEndGraceSeconds * 1000;
/** An event stamped this long before its session started still belongs to it. */
export const START_SLACK_MS = LIMITS.sessionStartSlackSeconds * 1000;

/** A sweep-closed (provisional) session still counts this long after its end. */
const SWEEP_COVER_MS = 6 * 3_600_000;

const presenceExpiry = (endedAt: Date) =>
	new Date(endedAt.getTime() + PRESENCE_TTL_DAYS * 86_400_000);

type EndedBy = "event" | "superseded" | "sweep";

/** The `$set` that ends a session at `endedAt` (kept 90 days after). */
const endFields = (at: Date, endedBy: EndedBy) => ({
	endedAt: at,
	endedBy,
	expiresAt: presenceExpiry(at),
});

/**
 * Open a session (inside the `session.start` transaction). Older open
 * sessions of the player are closed provisionally at this start; a replayed
 * (older) start never closes a newer session: it is stored already
 * superseded at the newer session's start instead (§5.4).
 */
export async function openPresence(
	input: {
		/** Play time carried over from the sessions before (./play-run.ts). */
		carriedSeconds: number;
		install: InstallCtx;
		map: string;
		name: string;
		occurredAt: Date;
		server: GameServerCtx;
		sessionId: string;
		steamId: string;
		userId: ObjectId;
	},
	session: ClientSession,
	now: Date
): Promise<boolean> {
	// A player has at most one open session: close the older ones provisionally.
	await GamePresenceModel.updateMany(
		{
			endedAt: null,
			sessionId: { $ne: input.sessionId },
			startedAt: { $lte: input.occurredAt },
			steamId: input.steamId,
		},
		{ $set: endFields(input.occurredAt, "superseded") },
		{ session }
	);
	const newer = await GamePresenceModel.findOne(
		{
			sessionId: { $ne: input.sessionId },
			startedAt: { $gt: input.occurredAt },
			steamId: input.steamId,
		},
		{ startedAt: 1 },
		{ session }
	)
		.sort({ startedAt: 1 })
		.lean();
	await GamePresenceModel.updateOne(
		{ installId: input.install.installId, sessionId: input.sessionId },
		{
			$setOnInsert: {
				...(newer
					? endFields(newer.startedAt, "superseded")
					: { endedAt: null, endedBy: null, expiresAt: null }),
				carriedSeconds: input.carriedSeconds,
				lastSeenAt: now,
				map: input.map,
				name: input.name,
				serverId: input.server._id,
				startedAt: input.occurredAt,
				steamId: input.steamId,
				userId: input.userId,
			},
		},
		{ session, upsert: true }
	);
	return !newer;
}

/** Close a session by `session.end` (inside its transaction). */
export async function closePresence(
	install: InstallCtx,
	sessionId: string,
	occurredAt: Date,
	session: ClientSession
): Promise<boolean> {
	const res = await GamePresenceModel.updateOne(
		{ installId: install.installId, sessionId },
		{ $set: endFields(occurredAt, "event") },
		{ session }
	);
	return res.matchedCount === 1;
}

/**
 * Move a provisional end forward to a late event that still belongs to the
 * session (best effort, outside the event transaction; never moves it back).
 */
export async function extendPresence(
	id: ObjectId,
	occurredAt: Date,
	now: Date
): Promise<void> {
	await GamePresenceModel.updateOne(
		{ _id: id, endedAt: { $lt: occurredAt } },
		{
			$set: {
				endedAt: occurredAt,
				expiresAt: presenceExpiry(occurredAt),
				lastSeenAt: now,
			},
		}
	);
}

/**
 * Open a session again that the sweep closed while the player stayed on the
 * server (an outage, or a server cut off from the API). Returns false when it
 * was not a swept one any more.
 */
export async function reopenPresence(
	id: ObjectId,
	now: Date
): Promise<boolean> {
	const res = await GamePresenceModel.updateOne(
		{ _id: id, endedBy: "sweep" },
		{
			$set: { endedAt: null, endedBy: null, expiresAt: null, lastSeenAt: now },
		}
	);
	return res.modifiedCount > 0;
}

/** "Playing on" of a reopened session: the sweep took it away (`clearPlayingOn`). */
export async function restorePlayingOn(
	server: GameServerCtx,
	steamId: string,
	now: Date
): Promise<void> {
	await ProfileModel.updateOne(
		{ serverIp: "", steamId },
		{
			$set: {
				lastPlayedAt: now,
				serverIp: server.address,
				status: server.name,
			},
		}
	);
}

/** Refresh `lastSeenAt` of the open sessions matching `filter`. */
const refreshOpen = (filter: Record<string, unknown>, now: Date) =>
	GamePresenceModel.updateMany(
		{ endedAt: null, ...filter },
		{ $set: { lastSeenAt: now } },
		shortLivedWrite()
	);

/** Refresh `lastSeenAt` of sessions that sent events in a batch / heartbeat. */
export async function touchPresence(
	installId: string,
	sessionIds: string[],
	now: Date
): Promise<void> {
	if (sessionIds.length === 0) {
		return;
	}
	await refreshOpen({ installId, sessionId: { $in: sessionIds } }, now);
}

/** Heartbeat `playerList` refreshes the open sessions of those players on this server. */
export async function touchPresenceBySteamIds(
	serverId: ObjectId,
	steamIds: string[],
	now: Date
): Promise<number> {
	if (steamIds.length === 0) {
		return 0;
	}
	const res = await refreshOpen({ serverId, steamId: { $in: steamIds } }, now);
	return res.modifiedCount;
}

/**
 * The player's "Playing on" goes with a swept session, as `session.end` does
 * it: a server that went offline never says goodbye, and the launcher and the
 * profile named it until it came back. A status set after the session's last
 * sign of life belongs to a newer join and stays.
 */
const clearPlayingOn = (steamId: string, lastSeenAt: Date) =>
	ProfileModel.updateOne(
		{
			lastPlayedAt: { $lte: lastSeenAt },
			serverIp: { $ne: "" },
			steamId,
		},
		{ $set: { lastPlayedAt: lastSeenAt, serverIp: "", status: "" } }
	);

/** Job `game-presence-sweep`: provisionally close sessions silent for 10 min. */
export async function sweepPresence(
	now = new Date(),
	signal?: AbortSignal
): Promise<number> {
	const cutoff = new Date(now.getTime() - LIMITS.presenceSweepSeconds * 1000);
	const stale = await GamePresenceModel.find({
		endedAt: null,
		lastSeenAt: { $lt: cutoff },
	})
		.select("_id lastSeenAt steamId")
		.limit(5000)
		.lean();
	let closed = 0;
	for (const p of stale) {
		// Shutdown (`stopJobs`): the rest is picked up by the next run.
		if (signal?.aborted) {
			break;
		}
		// biome-ignore lint/performance/noAwaitInLoops: bounded batch, guarded updates
		const res = await GamePresenceModel.updateOne(
			{ _id: p._id, endedAt: null },
			{ $set: endFields(p.lastSeenAt, "sweep") }
		);
		if (res.modifiedCount > 0) {
			closed += 1;
			await clearPlayingOn(p.steamId, p.lastSeenAt);
		}
	}
	return closed;
}

/**
 * Sessions on a server that cover `at` (started before it, not ended before
 * it; a provisional sweep end during an outage counts as covering).
 */
export function countSessionsAt(
	serverId: ObjectId,
	at: Date,
	session?: ClientSession
): Promise<number> {
	return GamePresenceModel.countDocuments(
		{
			$or: [
				{ endedAt: null },
				{ endedAt: { $gte: new Date(at.getTime() - END_GRACE_MS) } },
				{
					endedAt: { $gte: new Date(at.getTime() - SWEEP_COVER_MS) },
					endedBy: "sweep",
				},
			],
			serverId,
			startedAt: {
				$lte: new Date(at.getTime() + START_SLACK_MS),
			},
		},
		session ? { session } : {}
	);
}

/**
 * Whether a server may read private player data (wallet, inventory, roles,
 * bans, settings, quests …). Presence on a non-official server is only
 * self-reported, so tiers without the `value` capability (community) never
 * get private sections, whoever they claim is connected (§9.2).
 */
export const privateReadsAllowed = (server: GameServerCtx): boolean =>
	server.trust === "official" || server.capabilities.includes("value");

/** Steam ids with an open session (or ended < `graceSeconds` ago) on a server. */
export async function presentOnServer(
	serverId: ObjectId,
	steamIds: string[],
	now: Date,
	graceSeconds: number = LIMITS.privateGraceSeconds
): Promise<Set<string>> {
	const docs = await GamePresenceModel.find({
		$or: [
			{ endedAt: null },
			{ endedAt: { $gte: new Date(now.getTime() - graceSeconds * 1000) } },
		],
		serverId,
		steamId: { $in: steamIds },
	})
		.select("steamId")
		.lean();
	return new Set(docs.map((d) => d.steamId));
}
