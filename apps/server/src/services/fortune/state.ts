// The player's whole game as one answer (`FortuneState`): the board's own
// numbers from the pure rules, the hits log, the pending action and the
// weekly credit cap shared with Titan Farm.
import { farmWeekState } from "@hype/contracts/farm-catalog";
import type { FortuneHit, FortuneState } from "@hype/contracts/fortune";
import { fortuneBoardState } from "@hype/contracts/fortune-board";
import { FORTUNE_RULES } from "@hype/contracts/fortune-catalog";
import { DAY_MS } from "@hype/contracts/utc-day";
import { FortuneBoardModel, FortuneHitModel } from "@hype/db";

import { paidThisWeek } from "../farm/weekly-pay";
import type { Board, ObjectId } from "./board";
import { coreOf } from "./board";
import type { FortuneCtx } from "./context";
import { pendingView } from "./pending";
import { cardFor, playerCards } from "./players";

interface HitRow {
	_id: ObjectId;
	attackerId: ObjectId;
	blocked: boolean;
	coinsLost: number;
	createdAt: Date;
	kind: "attack" | "raid";
	landmarkId: string | null;
	mapId: string;
	revengedAt: Date | null;
}

/** Who hit the player, newest first (at most `hitsKept`). */
async function hitsOf(
	ctx: Pick<FortuneCtx, "now" | "session">,
	userId: ObjectId
): Promise<FortuneHit[]> {
	const rows = await FortuneHitModel.find(
		{ targetId: userId },
		{},
		{ session: ctx.session }
	)
		.sort({ createdAt: -1, _id: -1 })
		.limit(FORTUNE_RULES.hitsKept)
		.lean<HitRow[]>();
	if (rows.length === 0) {
		return [];
	}
	const attackers = await FortuneBoardModel.find(
		{ userId: { $in: rows.map((r) => r.attackerId) } },
		{ mapsDone: 1, steamId: 1, userId: 1 },
		{ session: ctx.session }
	).lean<Pick<Board, "mapsDone" | "steamId" | "userId">[]>();
	const boards = new Map(attackers.map((b) => [String(b.userId), b]));
	const cards = await playerCards(attackers, ctx.session);
	const revengeFrom = ctx.now.getTime() - FORTUNE_RULES.revengeDays * DAY_MS;
	return rows.flatMap((row) => {
		const by = boards.get(String(row.attackerId));
		return by
			? [
					{
						at: row.createdAt.toISOString(),
						blocked: row.blocked,
						by: cardFor(cards, by),
						canRevenge:
							row.revengedAt === null && row.createdAt.getTime() > revengeFrom,
						coinsLost: row.coinsLost,
						id: String(row._id),
						kind: row.kind,
						landmarkId: row.landmarkId,
						mapId: row.mapId,
					},
				]
			: [];
	});
}

/** The state of a board as the API answers it. */
export async function fortuneState(
	ctx: FortuneCtx,
	board: Board
): Promise<FortuneState> {
	// One query at a time: a transaction's session runs no parallel operations.
	const items = await hitsOf(ctx, board.userId);
	const pending = await pendingView(ctx, board);
	const paid = await paidThisWeek(board.userId, ctx.now, ctx.session);
	return {
		...fortuneBoardState(coreOf(board), ctx.now.getTime()),
		hits: { items, unread: Math.min(board.hitsUnread, items.length) },
		pending,
		week: farmWeekState(paid, ctx.now),
	};
}
