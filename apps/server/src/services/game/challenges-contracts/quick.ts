// Quick challenges (legacy titan/challenge/quick.sp `QuickChallenge_EndRound`):
// the first player to complete a round wins $10–30. The plugin reports the
// win; the server rolls the prize (fair RNG) and pays it through the kernel.
// One win per (server, round key); at most QUICK_CHALLENGE_MAX_PER_SERVER_HOUR
// wins per server and rolling hour.
import type { mongoose } from "@hype/db";
import { GameQuickChallengeWinModel } from "@hype/db";
import { randomInt } from "@hype/db/lib/fair";
import type { challengesQuickWin } from "@hype/game-contract";
import {
	QUICK_CHALLENGE_MAX_PER_SERVER_HOUR,
	QUICK_CHALLENGE_PRIZE_CENTS,
} from "@hype/game-contract";
import type { z } from "zod";

import type { EventCtx } from "../core/registry";

const HOUR_MS = 3_600_000;

export async function applyQuickWin(
	ctx: EventCtx,
	payload: z.infer<(typeof challengesQuickWin)["payload"]>
) {
	const serverId = ctx.server._id;
	const taken = await GameQuickChallengeWinModel.exists({
		challengeKey: payload.challengeKey,
		serverId,
	}).session(ctx.session);
	if (taken) {
		ctx.reject("ALREADY_WON", "This quick challenge was already won.");
	}
	const recent = await GameQuickChallengeWinModel.countDocuments(
		{
			createdAt: { $gt: new Date(ctx.receivedAt.getTime() - HOUR_MS) },
			serverId,
		},
		{ session: ctx.session }
	);
	if (recent >= QUICK_CHALLENGE_MAX_PER_SERVER_HOUR) {
		ctx.reject("RATE_LIMITED", "Too many quick challenges on this server.");
	}
	const cents = randomInt(
		QUICK_CHALLENGE_PRIZE_CENTS.min,
		QUICK_CHALLENGE_PRIZE_CENTS.max + 1
	);
	await GameQuickChallengeWinModel.create(
		[
			{
				cents,
				challengeKey: payload.challengeKey,
				eventId: ctx.eventId,
				kind: payload.kind,
				serverId,
				steamId: ctx.steamId as string,
				userId: ctx.userId as mongoose.Types.ObjectId,
			},
		],
		{ session: ctx.session }
	);
	await ctx.rewards.grant(
		ctx.userId as mongoose.Types.ObjectId,
		[{ cents, kind: "credits" }],
		{ reason: "challenges.quick.win" }
	);
	return { cents };
}
