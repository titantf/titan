// Seasonal events (legacy titan/event/**, titan/boss/*, §16.2 I6–I8):
// `seasonal.boss.defeated` grants the boss XP to every present participant
// through the reward kernel (boosts server-side, capped per player and UTC
// day), and the `seasonal` server section publishes the holiday calendar.
// SF2 page/escape and Rick May tribute XP arrive as `xp:<reason>` counters
// (reasons declared in the contract, applied by economy's `xp` prefix).
import { GameSeasonalDailyModel, ProfileModel } from "@hype/db";
import type { SeasonalServerSection } from "@hype/game-contract";
import {
	activeHolidays,
	SEASONAL_BOSS_REWARDS_PER_DAY,
	SEASONAL_BOSS_XP,
} from "@hype/game-contract";

import type { EventCtx } from "../core/registry";
import type { ObjectId } from "../core/types";
import { unique, utcDay } from "./common";

const MILLI = 1000;

export async function applyBossDefeated(
	ctx: EventCtx,
	p: { boss: string; participants: string[] }
): Promise<{ capped: string[]; rewarded: string[]; xp: number }> {
	const day = utcDay(ctx.receivedAt);
	const rewarded: string[] = [];
	const capped: string[] = [];
	for (const steamId of unique(p.participants)) {
		// biome-ignore lint/performance/noAwaitInLoops: grants are ordered inside one transaction
		const profile = await ProfileModel.findOne(
			{ steamId },
			{ userId: 1 },
			{ session: ctx.session }
		).lean<{ userId: ObjectId }>();
		if (!profile?.userId) {
			ctx.reject("NOT_PRESENT", `Unknown participant ${steamId}`);
		}
		const daily = await GameSeasonalDailyModel.findOne(
			{ day, steamId },
			{ bossRewards: 1 },
			{ session: ctx.session }
		).lean<{ bossRewards?: number }>();
		if ((daily?.bossRewards ?? 0) >= SEASONAL_BOSS_REWARDS_PER_DAY) {
			capped.push(steamId);
			continue;
		}
		await GameSeasonalDailyModel.updateOne(
			{ day, steamId },
			{
				$inc: { bossRewards: 1 },
				$setOnInsert: { day, steamId, userId: profile.userId },
			},
			{ session: ctx.session, upsert: true }
		);
		await ctx.rewards.grant(
			profile.userId,
			[
				{
					baseMilliXp: SEASONAL_BOSS_XP * MILLI,
					kind: "xp",
					reason: "bossDefeated",
				},
			],
			{ reason: ctx.type }
		);
		rewarded.push(steamId);
	}
	if (capped.length > 0) {
		ctx.audit({ boss: p.boss, capped });
	}
	return { capped, rewarded, xp: SEASONAL_BOSS_XP };
}

/** Bootstrap `seasonal`: holidays active on the current UTC day. */
export function seasonalSection(now = new Date()): SeasonalServerSection {
	return {
		active: activeHolidays(now),
		bossXp: SEASONAL_BOSS_XP,
		date: utcDay(now),
	};
}
