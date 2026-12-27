// `store.showdown.win` (#274): the XP of a won Showdown, the 1v1 that the
// consumable `Item_Showdown` starts (titan-consumables showdown.sp).
//
// One consumed item pays at most once: the win is claimed on the consume's own
// GameEvent row, inside the event transaction. Farming is kept off by limits
// over the last 24 hours, counted from the rewarded wins themselves (value
// events are kept far longer): wins per winner, one per pair whoever won, and
// losses per loser; and by the loser's account (level, not the winner's own
// titan.tf account). A win over a limit is applied without XP, so the player is
// told why. The plugin does not report a win over an opponent who did not
// fight, or one between two players on the same network address.
import { GameEventModel, GameStoreRefundModel, ProfileModel } from "@hype/db";
import {
	parseEventId,
	SHOWDOWN_FUNCTION,
	SHOWDOWN_LIMIT_HOURS,
	SHOWDOWN_LOSSES_MAX,
	SHOWDOWN_OPPONENT_LEVEL,
	SHOWDOWN_WIN_WINDOW_SECONDS,
	SHOWDOWN_WIN_XP,
	SHOWDOWN_WINS_MAX,
	type StoreConsumeResult,
	type StoreShowdownWinPayload,
	type StoreShowdownWinResult,
	storeShowdownWin,
} from "@hype/game-contract";

import { calculateLevel } from "../../core/level";
import type { EventCtx } from "../core/registry";
import type { ObjectId } from "../core/types";
import { ownerOf } from "./items";

/** Checks the consume that started the Showdown and claims its one win. */
async function claimWin(
	ctx: EventCtx,
	winner: string,
	payload: StoreShowdownWinPayload
): Promise<void> {
	const parsed = parseEventId(payload.consumeEventId);
	if (!parsed || parsed.installId !== ctx.install.installId) {
		ctx.reject("SHOWDOWN_NOT_FOUND", "Unknown Showdown");
	}
	const row = { installId: parsed.installId, seq: parsed.seq };
	const consume = await GameEventModel.findOne(
		row,
		{ appliedAt: 1, result: 1, status: 1, steamId: 1, type: 1 },
		{ session: ctx.session }
	).lean<{
		appliedAt?: Date;
		result?: StoreConsumeResult;
		status: string;
		steamId: string | null;
		type: string;
	}>();
	const players = [winner, payload.loserSteamId];
	if (
		consume?.type !== "store.consume" ||
		consume.status !== "applied" ||
		consume.result?.item.function !== SHOWDOWN_FUNCTION ||
		!players.includes(consume.steamId ?? "") ||
		winner === payload.loserSteamId
	) {
		ctx.reject("SHOWDOWN_NOT_FOUND", "Unknown Showdown");
	}
	const age = ctx.occurredAt.getTime() - (consume.appliedAt?.getTime() ?? 0);
	if (age > SHOWDOWN_WIN_WINDOW_SECONDS * 1000) {
		ctx.reject("SHOWDOWN_EXPIRED", "This Showdown is too long ago");
	}
	const refunded = await GameStoreRefundModel.exists({
		consumeEventId: payload.consumeEventId,
	}).session(ctx.session);
	if (refunded) {
		ctx.reject("SHOWDOWN_NOT_FOUND", "This Showdown never started");
	}
	const claimed = await GameEventModel.updateOne(
		{ ...row, "extra.showdownWonBy": { $exists: false } },
		{ $set: { "extra.showdownWonBy": winner } },
		{ session: ctx.session }
	);
	if (claimed.matchedCount === 0) {
		ctx.reject("SHOWDOWN_CLAIMED", "This Showdown was already won");
	}
}

/**
 * A Showdown that is refunded: its one win is closed. One that was won stays
 * spent. Written on the row that a win claims, so a win and a refund at the
 * same moment never both go through.
 */
export async function closeShowdown(
	ctx: EventCtx,
	{ installId, seq }: { installId: string; seq: number }
): Promise<void> {
	const closed = await GameEventModel.updateOne(
		{ "extra.showdownWonBy": { $exists: false }, installId, seq },
		{ $set: { "extra.showdownRefunded": true } },
		{ session: ctx.session }
	);
	if (closed.matchedCount === 0) {
		ctx.reject("NOT_REFUNDABLE", "This Showdown was already won");
	}
}

/** Why this win pays nothing (a line for the winner), null when it pays. */
async function unpaidReason(
	ctx: EventCtx,
	winner: { steamId: string; userId: ObjectId },
	loser: string
): Promise<string | null> {
	const profile = await ProfileModel.findOne(
		{ steamId: loser },
		{ score: 1, userId: 1 },
		{ session: ctx.session }
	).lean<{ score?: number; userId?: ObjectId | null }>();
	if (String(profile?.userId) === String(winner.userId)) {
		return "your opponent plays on your own titan.tf account";
	}
	if (calculateLevel(profile?.score ?? 0) < SHOWDOWN_OPPONENT_LEVEL) {
		return `your opponent is below level ${SHOWDOWN_OPPONENT_LEVEL}`;
	}
	const since = new Date(
		ctx.receivedAt.getTime() - SHOWDOWN_LIMIT_HOURS * 3_600_000
	);
	// This event's own row has no result yet, so it is not counted.
	const rewarded = async (who: Record<string, unknown>) => {
		const filter: Record<string, unknown> = {
			class: storeShowdownWin.class,
			receivedAt: { $gte: since },
			"result.rewarded": true,
			status: "applied",
			type: storeShowdownWin.type,
			...who,
		};
		return await GameEventModel.countDocuments(filter, {
			session: ctx.session,
		});
	};
	const pair = await rewarded({
		$or: [
			{ "payload.loserSteamId": loser, steamId: winner.steamId },
			{ "payload.loserSteamId": winner.steamId, steamId: loser },
		],
	});
	if (pair > 0) {
		return `you two already had a Showdown with XP in the last ${SHOWDOWN_LIMIT_HOURS} hours`;
	}
	if ((await rewarded({ steamId: winner.steamId })) >= SHOWDOWN_WINS_MAX) {
		return `you already got XP for ${SHOWDOWN_WINS_MAX} Showdowns in the last ${SHOWDOWN_LIMIT_HOURS} hours`;
	}
	if (
		(await rewarded({ "payload.loserSteamId": loser })) >= SHOWDOWN_LOSSES_MAX
	) {
		return `your opponent already lost ${SHOWDOWN_LOSSES_MAX} Showdowns with XP in the last ${SHOWDOWN_LIMIT_HOURS} hours`;
	}
	return null;
}

export async function applyShowdownWin(
	ctx: EventCtx,
	payload: StoreShowdownWinPayload
): Promise<StoreShowdownWinResult> {
	const winner = ownerOf(ctx);
	await claimWin(ctx, winner.steamId, payload);
	const unpaid = await unpaidReason(ctx, winner, payload.loserSteamId);
	if (unpaid) {
		return {
			message: `No XP for this Showdown: ${unpaid}.`,
			rewarded: false,
			xp: 0,
		};
	}
	const { xp } = await ctx.rewards.grant(
		winner.userId,
		[
			{
				baseMilliXp: SHOWDOWN_WIN_XP * 1000,
				exact: true,
				kind: "xp",
				noLevelRewards: true,
				reason: "other",
			},
		],
		{ reason: "store.showdown" }
	);
	return {
		message: `You won ${xp.toLocaleString("en-US")} XP in the Showdown.`,
		rewarded: true,
		xp,
	};
}
