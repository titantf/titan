// What `/arcade/daily` and the coin on Daily tasks show: the pocket, the week
// card, today's games and the play in progress. Read only.
import {
	WEEKLY_BONUS,
	weeklyBonusBase,
} from "@hype/contracts/daily-games/rewards";
import {
	type DailyGamesResponse,
	type DailyGamesState,
	GAME_IDS,
	type Reward,
} from "@hype/contracts/daily-games/types";
import {
	cardStamps,
	dayKey,
	MAX_COINS,
	missedDays,
	nextResetAt,
	WEEK_SIZE,
} from "@hype/contracts/daily-games/week";
import { ProfileModel } from "@hype/db";

import { type DailyPlayer, readAccount } from "./account";
import { DailyGamesError } from "./errors";
import { findOpenPlay, resultsOn, viewOf } from "./play-rows";
import { loadExpPack } from "./pool";

const fixedBonus = async (): Promise<Reward[]> =>
	weeklyBonusBase({ cosmetics: [], expPack: await loadExpPack() });

/** Where a player stands at `now`. Throws PROFILE_NOT_FOUND. */
export async function dailyGamesState(
	player: DailyPlayer,
	now = new Date()
): Promise<DailyGamesState> {
	const at = now.getTime();
	const today = dayKey(at);
	const [account, bonus, open, profile, results] = await Promise.all([
		readAccount(player),
		fixedBonus(),
		findOpenPlay(player),
		ProfileModel.findOne(
			{ userId: player.userId },
			{ gems: 1, score: 1 }
		).lean<{ gems?: number; score?: number }>(),
		resultsOn(player, today),
	]);
	if (!profile) {
		throw new DailyGamesError("PROFILE_NOT_FOUND");
	}
	return {
		balances: { gems: profile.gems ?? 0, xp: profile.score ?? 0 },
		claimedToday: account.lastClaimDay === today,
		coins: account.coins,
		// The stored count only starts again at the next claim.
		daysInRow: missedDays(account, today) > 0 ? 0 : account.daysInRow,
		games: GAME_IDS.map((id) => ({ id, playedToday: results[id] ?? null })),
		maxCoins: MAX_COINS,
		missedDays: missedDays(account, today),
		nextResetAt: new Date(nextResetAt(at)).toISOString(),
		openPlay: open ? viewOf(open) : null,
		week: {
			bonus,
			bonusCosmeticOneIn: WEEKLY_BONUS.cosmeticOneIn,
			completed: account.weeksCompleted,
			size: WEEK_SIZE,
			stamps: cardStamps(account, today),
		},
	};
}

/** The page's read: `player` is null for a visitor. */
export async function dailyGamesPage(
	player: DailyPlayer | null,
	now = new Date()
): Promise<DailyGamesResponse> {
	if (!player) {
		return { state: null, weeklyBonus: await fixedBonus() };
	}
	const state = await dailyGamesState(player, now);
	return { state, weeklyBonus: state.week.bonus };
}
