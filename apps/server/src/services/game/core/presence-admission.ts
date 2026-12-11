// Admission of a `session.start` (ARCHITECTURE.md §5.4): open sessions must be
// corroborated by the player count the server reported, a lower-trust server
// may not take over a player live on a higher-trust one, and concurrent starts
// on one server are serialised. A check that keeps failing is retried while
// young, then rejected with an alert for the operators.
import {
	GameAlertModel,
	GamePresenceModel,
	GameRateWindowModel,
	GameServerModel,
} from "@hype/db";
import { LIMITS } from "@hype/game-contract";

import { GameRejection, GameRetry } from "./errors";
import { reportedPlayers } from "./presence-live";
import type { ClientSession, GameServerCtx, ObjectId } from "./types";

/** A session is "live" while its server reported it this recently (batch or heartbeat). */
const SUPERSEDE_LIVE_MS = 3 * 60_000;

/**
 * A refused `session.start`: retried (10 s) while it is younger than
 * `presenceUncorroboratedRetrySeconds`, then an open alert of `kind` for the
 * server is raised (once, best effort) and the start is rejected.
 */
async function retryThenReject(
	server: GameServerCtx,
	ageMs: number,
	refusal: {
		alert: {
			data: Record<string, unknown>;
			kind: "presenceConflict" | "presenceUncorroborated";
			message: string;
		};
		code: string;
		message: string;
	}
): Promise<never> {
	if (ageMs < LIMITS.presenceUncorroboratedRetrySeconds * 1000) {
		throw new GameRetry(refusal.code, 10_000, refusal.message);
	}
	await GameAlertModel.updateOne(
		{ kind: refusal.alert.kind, resolvedAt: null, serverId: server._id },
		{
			$setOnInsert: {
				data: refusal.alert.data,
				message: refusal.alert.message,
			},
		},
		{ upsert: true }
	).catch(() => undefined);
	throw new GameRejection(refusal.code, refusal.message);
}

/**
 * Corroboration (§5.4): open sessions on a server may not exceed the player
 * count it reported (around the event's time) + 2. Beyond it, `session.start`
 * is retried for 5 min after the server FIRST sent it (`firstSeenAt`, not
 * `occurredAt`, so an outage backlog is not rejected on arrival), then
 * rejected and the server is flagged. Called before the transaction (cheap
 * pre-check) and again inside it, after `lockServerPresence`, so concurrent
 * `session.start`s can not all pass on the same count.
 */
export async function checkCorroboration(
	server: GameServerCtx,
	steamId: string,
	occurredAt: Date,
	now: Date,
	options: {
		batchPlayers?: number;
		firstSeenAt?: Date;
		session?: ClientSession;
	} = {}
): Promise<void> {
	const open = await GamePresenceModel.countDocuments(
		{
			endedAt: null,
			serverId: server._id,
			steamId: { $ne: steamId },
		},
		options.session ? { session: options.session } : {}
	);
	const allowed =
		(await reportedPlayers(server._id, occurredAt, now, options.batchPlayers)) +
		LIMITS.presenceCorroborationSlack;
	if (open < allowed) {
		return;
	}
	await retryThenReject(
		server,
		now.getTime() - (options.firstSeenAt ?? occurredAt).getTime(),
		{
			alert: {
				data: { allowed, open },
				kind: "presenceUncorroborated",
				message: "Sessions exceed the reported player count",
			},
			code: "PRESENCE_UNCORROBORATED",
			message: "More sessions than reported players",
		}
	);
}

/**
 * Serialise `session.start`s of one server inside their transactions: every
 * one writes the same per-server document, so concurrent transactions
 * conflict (and retry) instead of all counting the same open sessions.
 */
export async function lockServerPresence(
	serverId: ObjectId,
	session: ClientSession
): Promise<void> {
	await GameRateWindowModel.updateOne(
		{ key: `presence-lock:${String(serverId)}`, window: new Date(0) },
		{
			$inc: { count: 1 },
			$setOnInsert: { expiresAt: new Date(Date.UTC(9999, 0, 1)) },
		},
		{ session, upsert: true }
	);
}

/** Trust order for supersession (§5.4): a lower tier never ends a live higher one. */
function trustRank(trust: string | null | undefined): number {
	switch (trust) {
		case "official":
			return 2;
		case "dev":
			return 0;
		default:
			return 1;
	}
}

/**
 * A `session.start` from a non-official server may not supersede a live
 * session of the same player on a higher-trust server (a community token
 * could otherwise knock players off official servers and act as them).
 * Retried while young (the player may really be hopping and the old
 * server's `session.end` is on its way), then rejected and alerted.
 */
export async function checkSupersede(
	server: GameServerCtx,
	steamId: string,
	occurredAt: Date,
	now: Date
): Promise<void> {
	if (server.trust === "official") {
		return;
	}
	const rank = trustRank(server.trust);
	const live = await GamePresenceModel.find({
		endedAt: null,
		lastSeenAt: { $gte: new Date(now.getTime() - SUPERSEDE_LIVE_MS) },
		serverId: { $ne: server._id },
		startedAt: { $lte: occurredAt },
		steamId,
	})
		.select("serverId")
		.limit(5)
		.lean();
	if (live.length === 0) {
		return;
	}
	const servers = await GameServerModel.find({
		_id: { $in: live.map((p) => p.serverId) },
	})
		.select("trust")
		.lean<{ trust?: string | null }[]>();
	const higher = servers.some((s) => trustRank(s.trust) > rank);
	if (!higher) {
		return;
	}
	await retryThenReject(server, now.getTime() - occurredAt.getTime(), {
		alert: {
			data: { steamId },
			kind: "presenceConflict",
			message:
				"A lower-trust server claimed a player who is live on a higher-trust server",
		},
		code: "PRESENCE_CONFLICT",
		message: "The player has a live session on a higher-trust server",
	});
}
