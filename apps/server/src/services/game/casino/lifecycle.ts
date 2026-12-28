// Escrow lifecycle outside the games themselves:
// - `casino.mapEnd` (legacy core.sp:1196,1205 / titan-core.sp:1163,1172):
//   refunds open jackpot deposits and unfinished tower runs and cancels open
//   duels of the server — only escrow created at or before the event. With
//   `keepJackpot` (the plugin started, #2982) the jackpot is left alone;
// - `session.start` of a player: the `casino.jackpot.refunded` notice of each
//   jackpot refund they were away for (#1254), chained like `session.end`;
// - `session.end` of a player: refunds their unfinished tower run and cancels
//   their open duels. The foundation owns `session.end` and exposes no hook
//   list, so the step is chained after its handler, inside the same event
//   transaction (the quests-law pattern), keeping its result unchanged;
// - `game-casino-expire` (job, every 5 min): escrow without an event for 2 h is
//   refunded (crash fallback), and a jackpot round with one entrant older
//   than JACKPOT_LONE_BACKSTOP_SECONDS (the plugin's timeout refund did not
//   arrive), each document in its own transaction.
import {
	GameDuelModel,
	GameJackpotRoundModel,
	GameTowerRunModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import {
	CASINO_ESCROW_TIMEOUT_SECONDS,
	JACKPOT_LONE_BACKSTOP_SECONDS,
	JACKPOT_REFUNDED_NOTICE,
	type JackpotRefund,
	type MapEndPayload,
	type MapEndResult,
	sessionEnd,
	sessionStart,
} from "@hype/game-contract";
import { Failures } from "../../../lib/failures";
import type { EventCtx } from "../core/registry";
import { getEventHandler, type RegisteredEvent } from "../core/registry";
import { hasCapability } from "../core/trust";
import type { ObjectId } from "../core/types";
import { eventSettlement, type Settlement } from "./common";
import {
	cancelDuel,
	logJackpotRefunds,
	NO_REFUND,
	type RefundTotals,
	refundAll,
	refundJackpotRound,
	refundJackpotRounds,
	refundTowerRun,
} from "./escrow";

const ids = (docs: { _id: ObjectId }[]) => docs.map((d) => d._id);

export async function applyMapEnd(
	ctx: EventCtx,
	p: MapEndPayload
): Promise<MapEndResult> {
	const { session } = ctx;
	const serverId = ctx.server._id;
	const upTo = ctx.occurredAt;
	const s = eventSettlement(ctx, { map: p.map });
	// Sequential: operations of one transaction never run concurrently.
	const rounds = p.keepJackpot
		? []
		: await GameJackpotRoundModel.find(
				{ serverId, startedAt: { $lte: upTo }, status: "open" },
				{ _id: 1 },
				{ session }
			).lean();
	const runs = await GameTowerRunModel.find(
		{ serverId, startedAt: { $lte: upTo }, status: "active" },
		{ _id: 1 },
		{ session }
	).lean();
	const duels = await GameDuelModel.find(
		{ createdAtGame: { $lte: upTo }, serverId, status: "open" },
		{ _id: 1 },
		{ session }
	).lean();
	const jackpot = await refundJackpotRounds(s, ids(rounds), "map_end", upTo);
	ctx.afterCommit(() => logJackpotRefunds(jackpot.refunds));
	const towers = await refundAll(ids(runs), (id) =>
		refundTowerRun(s, id, "mapEnd", upTo)
	);
	const duelRefunds = await refundAll(ids(duels), (id) =>
		cancelDuel(s, id, "mapEnd", upTo)
	);
	ctx.audit({
		duels: duelRefunds.count,
		jackpotEntries: jackpot.count,
		towers: towers.count,
	});
	return {
		duelsCancelled: duelRefunds.count,
		jackpot: jackpot.refunds,
		jackpotRefunds: jackpot.count,
		refundedCents: jackpot.cents + towers.cents + duelRefunds.cents,
		refundedCoins: jackpot.coins + towers.coins + duelRefunds.coins,
		towerRefunds: towers.count,
	};
}

/** The leaver's tower run is refunded and their open duels are cancelled. */
export async function settleLeaver(ctx: EventCtx): Promise<RefundTotals> {
	const { session, userId } = ctx;
	if (!userId) {
		return NO_REFUND;
	}
	const serverId = ctx.server._id;
	const upTo = ctx.occurredAt;
	const s = eventSettlement(ctx);
	const runs = await GameTowerRunModel.find(
		{ serverId, startedAt: { $lte: upTo }, status: "active", userId },
		{ _id: 1 },
		{ session }
	).lean();
	const duels = await GameDuelModel.find(
		{
			$or: [{ challengerUserId: userId }, { opponentUserId: userId }],
			createdAtGame: { $lte: upTo },
			serverId,
			status: "open",
		},
		{ _id: 1 },
		{ session }
	).lean();
	const towers = await refundAll(ids(runs), (id) =>
		refundTowerRun(s, id, "disconnect", upTo)
	);
	const duelRefunds = await refundAll(ids(duels), (id) =>
		cancelDuel(s, id, "disconnect", upTo)
	);
	return {
		cents: towers.cents + duelRefunds.cents,
		coins: towers.coins + duelRefunds.coins,
		count: towers.count + duelRefunds.count,
	};
}

const CHAINED = Symbol.for("hype.game.casino.sessionEndChained");
type Chained = RegisteredEvent & { [CHAINED]?: true };

/** Chain `settleLeaver` after the foundation's `session.end` handler (idempotent). */
export function chainSessionEndRefunds(): void {
	const reg = getEventHandler(sessionEnd.type) as Chained | undefined;
	if (!reg) {
		throw new Error("casino: session.end must be registered first");
	}
	if (reg[CHAINED]) {
		return;
	}
	const inner = reg.handler;
	reg.handler = async (ctx, payload, session) => {
		const result = await inner(ctx, payload, session);
		const refunds = await settleLeaver(ctx);
		if (refunds.count > 0) {
			ctx.audit({ casinoRefunds: refunds });
		}
		return result;
	};
	reg[CHAINED] = true;
}

/** At most this many waiting refund notices per join (the rest come next join). */
const NOTICE_BATCH = 10;

/**
 * The `casino.jackpot.refunded` notice of each jackpot refund the joining
 * player was away for, once: the round's `noticeSteamIds` loses them in the
 * same `session.start` transaction. Only where the casino runs.
 */
export async function deliverRefundNotices(ctx: EventCtx): Promise<number> {
	const { session, steamId } = ctx;
	if (!(steamId && hasCapability(ctx.server, "casino"))) {
		return 0;
	}
	const rounds = await GameJackpotRoundModel.find(
		{ noticeSteamIds: steamId },
		{ entries: 1, refundReason: 1, roundId: 1 },
		{ session }
	)
		.sort({ refundedAt: 1 })
		.limit(NOTICE_BATCH)
		.lean();
	if (rounds.length === 0) {
		return 0;
	}
	for (const round of rounds) {
		const mine = round.entries.filter((e) => e.steamId === steamId);
		ctx.notice(steamId, JACKPOT_REFUNDED_NOTICE, {
			amountCents: mine.reduce((sum, e) => sum + e.cents, 0),
			coins: mine.reduce((sum, e) => sum + (e.coins ?? 0), 0),
			reason: round.refundReason ?? "",
			roundId: round.roundId,
		});
	}
	await GameJackpotRoundModel.updateMany(
		{ _id: { $in: ids(rounds) } },
		{ $pull: { noticeSteamIds: steamId } },
		{ session }
	);
	return rounds.length;
}

const NOTICES_CHAINED = Symbol.for("hype.game.casino.sessionStartChained");
type NoticesChained = RegisteredEvent & { [NOTICES_CHAINED]?: true };

/** Chain `deliverRefundNotices` after the `session.start` handler (idempotent). */
export function chainSessionStartNotices(): void {
	const reg = getEventHandler(sessionStart.type) as NoticesChained | undefined;
	if (!reg) {
		throw new Error("casino: session.start must be registered first");
	}
	if (reg[NOTICES_CHAINED]) {
		return;
	}
	const inner = reg.handler;
	reg.handler = async (ctx, payload, session) => {
		const result = await inner(ctx, payload, session);
		await deliverRefundNotices(ctx);
		return result;
	};
	reg[NOTICES_CHAINED] = true;
}

/* ----------------------------------- job ----------------------------------- */

const JOB_BATCH = 200;

function jobSettlement(
	session: Settlement["session"],
	type: string,
	id: ObjectId
): Settlement {
	return {
		meta: { job: "game-casino-expire" },
		reason: "game:casino.expire",
		ref: { id, type },
		session,
	};
}

/** Refund escrow whose last event is older than 2 h (crash fallback). */
export async function expireCasinoEscrow(now = new Date()): Promise<{
	duels: number;
	jackpotRounds: number;
	towerRuns: number;
}> {
	const cutoff = new Date(now.getTime() - CASINO_ESCROW_TIMEOUT_SECONDS * 1000);
	const loneCutoff = new Date(
		now.getTime() - JACKPOT_LONE_BACKSTOP_SECONDS * 1000
	);
	const filter = { lastEventAt: { $lt: cutoff } };
	const [lone, rounds, runs, duels] = await Promise.all([
		GameJackpotRoundModel.find(
			{
				"entries.1": { $exists: false },
				startedAt: { $lt: loneCutoff },
				status: "open",
			},
			{ _id: 1 }
		)
			.limit(JOB_BATCH)
			.lean(),
		GameJackpotRoundModel.find({ ...filter, status: "open" }, { _id: 1 })
			.limit(JOB_BATCH)
			.lean(),
		GameTowerRunModel.find({ ...filter, status: "active" }, { _id: 1 })
			.limit(JOB_BATCH)
			.lean(),
		GameDuelModel.find({ ...filter, status: "open" }, { _id: 1 })
			.limit(JOB_BATCH)
			.lean(),
	]);
	const failures = new Failures();
	// One that fails does not stop the others; the next run tries it again.
	const each = async (
		list: { _id: ObjectId }[],
		type: string,
		fn: (s: Settlement, id: ObjectId) => Promise<RefundTotals>
	) => {
		let done = 0;
		for (const { _id } of list) {
			// biome-ignore lint/performance/noAwaitInLoops: one transaction per escrow
			const r = await failures.run(
				{ action: "game.casino_expire_failed", id: String(_id), type },
				() =>
					withTransaction((session) =>
						fn(jobSettlement(session, type, _id), _id)
					)
			);
			done += r && r.count > 0 ? 1 : 0;
		}
		return done;
	};
	// Keyed by round: a retried transaction overwrites its aborted attempt.
	const refunds = new Map<string, JackpotRefund[]>();
	const jackpot =
		(why: "expired" | "timeout") => async (s: Settlement, id: ObjectId) => {
			const r = await refundJackpotRound(s, id, why, now, why === "timeout");
			if (r.count > 0) {
				refunds.set(String(id), r.refunds);
			}
			return r;
		};
	// Lone rounds first ("timeout"); an idle one of them is then already refunded.
	const loneDone = await each(lone, "GameJackpotRound", jackpot("timeout"));
	const idleDone = await each(rounds, "GameJackpotRound", jackpot("expired"));
	logJackpotRefunds([...refunds.values()].flat());
	const expired = {
		duels: await each(duels, "GameDuel", (s, id) =>
			cancelDuel(s, id, "expired", now)
		),
		jackpotRounds: loneDone + idleDone,
		towerRuns: await each(runs, "GameTowerRun", (s, id) =>
			refundTowerRun(s, id, "expired", now)
		),
	};
	failures.throwIfAny("stakes left in game could not be refunded");
	return expired;
}
