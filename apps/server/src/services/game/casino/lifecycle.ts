// Escrow lifecycle outside the games themselves:
// - `casino.mapEnd` (legacy core.sp:1196,1205 / titan-core.sp:1163,1172):
//   refunds open jackpot deposits and unfinished tower stakes and cancels open
//   duels of the server — only escrow created at or before the event;
// - `session.end` of a player: refunds their unfinished tower run and cancels
//   their open duels. The foundation owns `session.end` and exposes no hook
//   list, so the step is chained after its handler, inside the same event
//   transaction (the quests-law pattern), keeping its result unchanged;
// - `game-casino-expire` (job, every 5 min): escrow without an event for 2 h is
//   refunded (crash fallback), each document in its own transaction.
import {
	GameDuelModel,
	GameJackpotRoundModel,
	GameTowerRunModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import type { MapEndPayload, MapEndResult } from "@hype/game-contract";
import { CASINO_ESCROW_TIMEOUT_SECONDS, sessionEnd } from "@hype/game-contract";
import type { EventCtx, RegisteredEvent } from "../core/registry";
import { getEventHandler } from "../core/registry";
import type { ObjectId } from "../core/types";
import type { Settlement } from "./common";
import { eventSettlement } from "./common";
import type { RefundTotals } from "./escrow";
import {
	cancelDuel,
	refundAll,
	refundJackpotRound,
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
	const rounds = await GameJackpotRoundModel.find(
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
	const jackpot = await refundAll(ids(rounds), (id) =>
		refundJackpotRound(s, id, "mapEnd", upTo)
	);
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
		jackpotRefunds: jackpot.count,
		refundedCents: jackpot.cents + towers.cents + duelRefunds.cents,
		towerRefunds: towers.count,
	};
}

/** The leaver's tower run is refunded and their open duels are cancelled. */
export async function settleLeaver(ctx: EventCtx): Promise<RefundTotals> {
	const { session, userId } = ctx;
	if (!userId) {
		return { cents: 0, count: 0 };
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
	const filter = { lastEventAt: { $lt: cutoff } };
	const [rounds, runs, duels] = await Promise.all([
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
	const each = async (
		list: { _id: ObjectId }[],
		type: string,
		fn: (s: Settlement, id: ObjectId) => Promise<RefundTotals>
	) => {
		let done = 0;
		for (const { _id } of list) {
			// biome-ignore lint/performance/noAwaitInLoops: one transaction per escrow
			const r = await withTransaction((session) =>
				fn(jobSettlement(session, type, _id), _id)
			);
			done += r.count > 0 ? 1 : 0;
		}
		return done;
	};
	return {
		duels: await each(duels, "GameDuel", (s, id) =>
			cancelDuel(s, id, "expired", now)
		),
		jackpotRounds: await each(rounds, "GameJackpotRound", (s, id) =>
			refundJackpotRound(s, id, "expired", now)
		),
		towerRuns: await each(runs, "GameTowerRun", (s, id) =>
			refundTowerRun(s, id, "expired", now)
		),
	};
}
