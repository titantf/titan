// Presence rules of a player event (ARCHITECTURE.md §5.4): the acting player's
// session must cover `occurredAt` (provisional ends are extended by late
// events), and every player a payload names must have had a session on the
// same server then. Rejected when it can never hold, retried while the
// session may still be on its way.
import { GamePresenceModel } from "@hype/db";
import { LIMITS } from "@hype/game-contract";

import { GameRejection, GameRetry } from "./errors";
import { END_GRACE_MS, extendPresence, START_SLACK_MS } from "./presence";
import type { GameServerCtx, InstallCtx, ObjectId } from "./types";

/** An event this much older than its arrival is a replay (outage backlog). */
const REPLAY_AFTER_MS = 30_000;

const notPresent = (message: string) =>
	new GameRejection("NOT_PRESENT", message);

/**
 * Whether the player started another session after `p`, up to `until`: a
 * later session elsewhere ends a provisional one. `sameStart` also counts a
 * session that started at the same instant as `p`.
 */
const laterSessionExists = (
	p: { _id: ObjectId; startedAt: Date },
	steamId: string,
	until: Date,
	{ sameStart }: { sameStart: boolean }
) =>
	GamePresenceModel.exists({
		_id: { $ne: p._id },
		startedAt: { [sameStart ? "$gte" : "$gt"]: p.startedAt, $lte: until },
		steamId,
	});

/**
 * Validate the acting player's session for an event (not `session.start`).
 * Throws `GameRejection`/`GameRetry NOT_PRESENT`; extends provisional
 * sessions (best effort, outside the event transaction).
 */
export async function checkPresence(
	install: InstallCtx,
	steamId: string,
	sessionId: string | null,
	occurredAt: Date,
	now: Date
): Promise<void> {
	const fresh =
		now.getTime() - occurredAt.getTime() < LIMITS.notPresentRetrySeconds * 1000;
	if (!sessionId) {
		throw notPresent("Player event without a session");
	}
	const p = await GamePresenceModel.findOne({
		installId: install.installId,
		sessionId,
	}).lean();
	if (!p) {
		if (fresh) {
			throw new GameRetry("NOT_PRESENT", 2000, "Session not known yet");
		}
		throw notPresent("Unknown session");
	}
	if (p.steamId !== steamId) {
		throw notPresent("Session belongs to another player");
	}
	const t = occurredAt.getTime();
	if (t < p.startedAt.getTime() - START_SLACK_MS) {
		throw notPresent("Event predates its session");
	}
	if (!p.endedAt) {
		return;
	}
	if (p.endedBy === "event") {
		if (t > p.endedAt.getTime() + END_GRACE_MS) {
			throw notPresent("Session already ended");
		}
		return;
	}
	// Superseded by a session elsewhere: the old server's final flush may be
	// stamped a little after the new start (clock skew), same grace as `event`.
	if (p.endedBy === "superseded" && t <= p.endedAt.getTime() + END_GRACE_MS) {
		return;
	}
	// Provisional end (sweep / superseded). An event inside the known window is
	// valid even when it arrives after the player's next session started (the
	// old server was still draining its outbox when the player moved).
	if (t <= p.endedAt.getTime()) {
		return;
	}
	// Past the provisional end: a later session elsewhere wins.
	if (await laterSessionExists(p, steamId, occurredAt, { sameStart: true })) {
		throw notPresent("Player started another session before this event");
	}
	await extendPresence(p._id, occurredAt, now);
}

/**
 * Another player named in a payload (bounty target, duel opponent, winners)
 * must have had a session on the same server covering `occurredAt`, judged
 * as of `occurredAt` with the provisional rules of `checkPresence`: a session
 * closed by the sweep (an outage) still covers later events unless the
 * player started a session elsewhere before them. While a referenced session
 * is unknown and the event young, a REPLAYED event (or one whose referenced
 * player's `session.start` is in the same batch) is retried, never rejected:
 * that session may still be on its way. A live event naming an absent player
 * is rejected at once.
 */
export async function checkReferencedPresence(
	server: GameServerCtx,
	steamIds: string[],
	occurredAt: Date,
	now: Date = new Date(),
	firstSeenAt: Date = occurredAt,
	mayArrive: (steamId: string) => boolean = () => false
): Promise<void> {
	const t = occurredAt.getTime();
	const young =
		now.getTime() - firstSeenAt.getTime() <
		LIMITS.notPresentRetrySeconds * 1000;
	const replayed = now.getTime() - t > REPLAY_AFTER_MS;
	for (const steamId of new Set(steamIds)) {
		// biome-ignore lint/performance/noAwaitInLoops: few ids, early exit
		const p = await GamePresenceModel.findOne({
			serverId: server._id,
			startedAt: { $lte: new Date(t + START_SLACK_MS) },
			steamId,
		})
			.sort({ startedAt: -1 })
			.select("_id endedAt endedBy startedAt")
			.lean();
		let covered = false;
		if (p) {
			if (!p.endedAt || p.endedAt.getTime() >= t - END_GRACE_MS) {
				covered = true;
			} else if (p.endedBy === "sweep") {
				// Provisional end: covered unless a later session elsewhere won.
				covered = !(await laterSessionExists(p, steamId, occurredAt, {
					sameStart: false,
				}));
			}
		}
		if (covered) {
			continue;
		}
		if (young && (replayed || mayArrive(steamId))) {
			throw new GameRetry(
				"NOT_PRESENT",
				5000,
				`Referenced player ${steamId} not known on this server yet`
			);
		}
		throw notPresent(`Referenced player ${steamId} is not on this server`);
	}
}
