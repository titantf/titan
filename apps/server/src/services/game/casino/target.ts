// Target elimination (legacy titan/target/function.sp): the first team to kill
// the enemy target wins; every human teammate of the killer gets a random
// $1.00–$20.00. The server rolls the amounts and grants them through the
// reward kernel (credits out, ledger `ref: GameEvent`).
import { GameTargetRoundModel } from "@hype/db";
import { randomInt } from "@hype/db/lib/fair";
import type { TargetWinPayload, TargetWinResult } from "@hype/game-contract";
import {
	TARGET_COOLDOWN_SECONDS,
	TARGET_REWARD_CENTS,
} from "@hype/game-contract";

import type { EventCtx } from "../core/registry";
import { playerBySteamId } from "./common";

export async function applyTargetWin(
	ctx: EventCtx,
	p: TargetWinPayload
): Promise<TargetWinResult> {
	const { session } = ctx;
	const serverId = ctx.server._id;
	if (
		await GameTargetRoundModel.exists({
			roundKey: p.roundKey,
			serverId,
		}).session(session)
	) {
		ctx.reject("ROUND_SETTLED", "This target elimination was already paid");
	}
	const recent = await GameTargetRoundModel.exists({
		paidAt: {
			$gt: new Date(ctx.occurredAt.getTime() - TARGET_COOLDOWN_SECONDS * 1000),
		},
		serverId,
	}).session(session);
	if (recent) {
		ctx.reject("RATE_LIMITED", "A target elimination was paid moments ago");
	}
	const payouts: TargetWinResult["payouts"] = [];
	for (const steamId of p.winners) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction, ordered grants
		const winner = await playerBySteamId(ctx, steamId);
		const cents = randomInt(
			TARGET_REWARD_CENTS.min,
			TARGET_REWARD_CENTS.max + 1
		);
		await ctx.rewards.grant(winner.userId, [{ cents, kind: "credits" }], {
			reason: "minigames.target.win",
		});
		payouts.push({ cents, steamId });
	}
	const totalCents = payouts.reduce((sum, x) => sum + x.cents, 0);
	await GameTargetRoundModel.create(
		[
			{
				eventId: ctx.eventId,
				killerSteamId: p.killerSteamId,
				paidAt: ctx.occurredAt,
				payouts,
				roundKey: p.roundKey,
				serverId,
				totalCents,
				victimSteamId: p.victimSteamId,
			},
		],
		{ session }
	);
	ctx.audit({ roundKey: p.roundKey, totalCents, winners: payouts.length });
	return { payouts, totalCents };
}
