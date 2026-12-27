// The Double XP cheat code (#264): the one place that decides whether XP
// counts twice.
//
// The reward kernel (core/rewards.ts) multiplies every XP reward by what each
// registered provider returns, so this one provider covers kills, contracts,
// quests, missions, challenges and rewards claimed on the website alike. The
// rule: every other boost is worked out first, then all of that XP counts
// double. One code runs at a time (a second one adds time, never more XP,
// store/cheat-personal.ts), and a rebirth still comes last.
//
// XP counts by the moment it was earned, not by when the event arrived. A
// replayed event is stopped by the event log before any reward is granted.
import { CheatCodeModel } from "@hype/db";
import { DOUBLE_XP_CHEAT_KEY, DOUBLE_XP_MULTIPLIER } from "@hype/game-contract";

import type { XpBoostInput } from "../core/rewards";
import type { ClientSession, ObjectId } from "../core/types";

/** XP that is a fixed amount written on an item, as on the website. */
export const FIXED_REASONS: ReadonlySet<string> = new Set(["expPack"]);

/**
 * The player's Double XP code at `at` (from its start up to, not including,
 * its end), or null.
 */
export async function activeDoubleXp(
	userId: ObjectId | string,
	at: Date = new Date(),
	session?: ClientSession
): Promise<{ until: Date } | null> {
	const row = await CheatCodeModel.findOne(
		{
			expiresAt: { $gt: at },
			key: DOUBLE_XP_CHEAT_KEY,
			kind: "personal",
			startedAt: { $lte: at },
			userId,
		},
		{ expiresAt: 1 },
		{ session }
	)
		.sort({ expiresAt: -1 })
		.lean<{ expiresAt: Date }>();
	return row ? { until: row.expiresAt } : null;
}

/** XP boost provider of the reward kernel: 2 while the code runs, else 1. */
export async function doubleXpBoost({
	ctx,
	reason,
	userId,
}: XpBoostInput): Promise<number> {
	if (FIXED_REASONS.has(reason)) {
		return 1;
	}
	const active = await activeDoubleXp(userId, ctx.occurredAt, ctx.session);
	return active ? DOUBLE_XP_MULTIPLIER : 1;
}
