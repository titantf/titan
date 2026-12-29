// Splits the milli-XP of a grant into whole career and season XP, and pays the
// season's part. The reward kernel (./rewards.ts) is the only caller.
import { GamePlayerStateModel } from "@hype/db";
import { progressInLevel } from "@hype/game-contract";

import { careerXpOf } from "../../core/career-xp";
import { addSeasonXp, seasonXpTime } from "../../progression/seasons/xp";
import type { EventCtx } from "./registry";
import { heldSeasonStats, seasonStatsTaken } from "./season-report";
import type { ObjectId } from "./types";

/** The player an XP grant is for. */
export interface XpUser {
	country: string | null;
	rebirths: number;
	steamId: string;
	userId: ObjectId;
}

/**
 * The XP without the rebirth boost also goes to the player's season XP (never
 * to a wallet, never through the level-up hooks); the `season` section's hot
 * paths follow. The stats of the same report go in the same write.
 */
export async function grantSeasonXp(ctx: EventCtx, user: XpUser, xp: number) {
	const season = await addSeasonXp({
		country: user.country,
		now: seasonXpTime(ctx.occurredAt, ctx.receivedAt),
		session: ctx.session,
		stats: heldSeasonStats(ctx, user.userId),
		steamId: user.steamId,
		userId: user.userId,
		xp,
	});
	if (season && String(ctx.userId) === String(user.userId)) {
		seasonStatsTaken(ctx);
	}
	// Late XP of a season that is over: the game shows the running season.
	if (!season || season.endsAt <= ctx.receivedAt) {
		return;
	}
	const p = progressInLevel(season.xp);
	ctx.hot(user.steamId, "season.xp", season.xp);
	ctx.hot(user.steamId, "season.level", p.level);
	ctx.hot(user.steamId, "season.xpIntoLevel", p.xpIntoLevel);
	ctx.hot(user.steamId, "season.xpForNextLevel", p.xpForNextLevel);
}

/** The same whole XP for career and season; the milli-XP kept from other grants stays. */
export function exactXp(milliXp: number) {
	const { xp } = careerXpOf(milliXp, 0);
	return { carryMilli: 0, careerXp: xp, seasonXp: xp };
}

/**
 * Whole career and season XP of a grant, with the milli-XP left of each kept
 * for the next one. Without a rebirth both are the same number and share one
 * remainder; the season's own remainder starts at the first rebirth.
 */
export async function settleXp(ctx: EventCtx, user: XpUser, milliXp: number) {
	const state = await GamePlayerStateModel.findOne(
		{ steamId: user.steamId },
		{ accrual: 1 },
		{ session: ctx.session }
	).lean<{ accrual?: Record<string, number> }>();
	const carryMilli = state?.accrual?.xpMilli ?? 0;
	const career = careerXpOf(milliXp, user.rebirths, carryMilli);
	const season =
		user.rebirths > 0
			? careerXpOf(milliXp, 0, state?.accrual?.seasonXpMilli ?? carryMilli)
			: career;
	await GamePlayerStateModel.updateOne(
		{ steamId: user.steamId },
		{
			$set: {
				"accrual.xpMilli": career.restMilli,
				...(user.rebirths > 0
					? { "accrual.seasonXpMilli": season.restMilli }
					: {}),
				userId: user.userId,
			},
			$setOnInsert: { steamId: user.steamId },
		},
		{ session: ctx.session, upsert: true }
	);
	return { carryMilli, careerXp: career.xp, seasonXp: season.xp };
}
