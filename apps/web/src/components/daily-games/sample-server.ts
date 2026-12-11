// The server of the preview page: the three calls Daily Games needs, done on
// the sample world with the real rules. Engineering can read these as the
// order of work for the real routes (check, change, pay, answer).
import { applyMove, startPlay, viewPlay } from "./rules/play";
import { addToBalances, rollWeeklyBonus } from "./rules/rewards";
import { streamRng } from "./rules/rng";
import { claimCoin, dayKey, spendCoin } from "./rules/week";
import type { SampleWorld } from "./sample-daily-games";
import { SAMPLE_POOL } from "./sample-daily-games";
import type { GameId, GameMove, Reward } from "./types";
import { GAME_IDS } from "./types";

const SEED_BASE = 4100;
const BONUS_STREAM = 2;

/** `POST …/claim`. Null when today's coin cannot be claimed. */
export function claimInWorld(
	world: SampleWorld,
	now: number
): { weeklyBonus: Reward[] | null; world: SampleWorld } | null {
	const claim = claimCoin(world.account, dayKey(now));
	if (!claim) {
		return null;
	}
	const weeklyBonus = claim.weekComplete
		? rollWeeklyBonus(
				streamRng(SEED_BASE + claim.account.weeksCompleted, BONUS_STREAM),
				SAMPLE_POOL
			)
		: null;
	return {
		weeklyBonus,
		world: {
			...world,
			account: claim.account,
			balances: weeklyBonus
				? addToBalances(world.balances, weeklyBonus)
				: world.balances,
		},
	};
}

/** `POST …/plays`: spends one coin and deals the game. */
export function startInWorld(
	world: SampleWorld,
	game: GameId,
	now: number
): SampleWorld | null {
	const open = world.record ? viewPlay(world.record, SAMPLE_POOL) : null;
	const account = spendCoin(world.account, game, dayKey(now));
	if (!account || (open && !open.done)) {
		return null;
	}
	const seed = SEED_BASE + world.plays * 97 + GAME_IDS.indexOf(game) * 13;
	return {
		...world,
		account,
		plays: world.plays + 1,
		record: startPlay(game, `sample-play-${world.plays + 1}`, seed),
	};
}

/** `POST …/plays/:id/moves`: one choice in, the new board out. */
export function moveInWorld(
	world: SampleWorld,
	move: GameMove
): SampleWorld | null {
	const record = world.record ? applyMove(world.record, move) : null;
	if (!record) {
		return null;
	}
	const { result } = viewPlay(record, SAMPLE_POOL);
	if (!result) {
		return { ...world, record };
	}
	// The last choice: pay once, and remember today's result for this game.
	return {
		...world,
		balances: addToBalances(world.balances, result.rewards),
		record,
		results: { ...world.results, [record.game]: result },
	};
}

/** Puts a finished play away (the stage was closed). */
export const clearPlay = (world: SampleWorld): SampleWorld => ({
	...world,
	record: null,
});
