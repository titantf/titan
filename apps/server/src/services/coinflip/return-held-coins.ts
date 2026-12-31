// The weekly Lucky Coins reset (../casino/lottery.ts) also covers the coins
// that wait in a coinflip, in the super jackpot (#1770) or on a roulette,
// blackjack, poker or crash table (#848), in a bingo draw (#220), in a round of
// Hold the Beat (#210), in an open round of Mines (#6313) or in bets on a vote
// (#397): those games end and give the coins back first, so nobody can keep
// coins over the reset by putting them into a game. The games on the game
// servers (jackpot, duels, Towers) are left alone: they end within a map, and
// their coins stay with their players (#4541).
import { JackpotModel, type mongoose } from "@hype/db";

import { Failures } from "../../lib/failures";
import { refundBingoRounds } from "../casino/bingo-refund";
import { refundBlackjackRounds } from "../casino/blackjack-refund";
import { refundCrashRounds } from "../casino/crash-refund";
import { refundPokerTables } from "../casino/poker-refund";
import { refundRhythmRounds } from "../casino/rhythm-end";
import { refundRouletteRounds } from "../casino/roulette-refund";
import { refundMinesRounds } from "../casino/solo-mines";
import { refundVoteBets } from "../workshop/vote-bet-settle";
import { cancelOpenFlips } from "./coinflips";
import { refundCoinRound } from "./jackpot-refund";
import { invalidateCoinflipReads } from "./read-cache";

const WHY =
	"Lucky Coins were reset with the weekly lottery draw, so this game ended without a winner.";

const WITH_COINS = { coins: { $gt: 0 }, ended: false } as const;

/** End the super jackpot round that holds coins; how many ended. */
async function refundJackpot(now: Date): Promise<number> {
	let ended = 0;
	const rounds = await JackpotModel.find(WITH_COINS)
		.select("_id")
		.lean<{ _id: mongoose.Types.ObjectId }[]>();
	for (const { _id } of rounds) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction per round
		if (await refundCoinRound(_id, now, WHY)) {
			ended += 1;
		}
	}
	return ended;
}

/**
 * End every open game that holds Lucky Coins; returns how many ended. A game
 * that fails does not stop the others; the call throws once all were tried.
 */
export async function returnHeldCoins(now = new Date()): Promise<number> {
	const games: [game: string, refund: () => Promise<number>][] = [
		[
			"coinflip",
			() =>
				cancelOpenFlips(
					{ ...WITH_COINS, participantId: null },
					{ message: WHY, now }
				),
		],
		["jackpot", () => refundJackpot(now)],
		["roulette", () => refundRouletteRounds(now, WHY)],
		["blackjack", () => refundBlackjackRounds(now, WHY)],
		["poker", () => refundPokerTables(now, WHY)],
		["bingo", () => refundBingoRounds(now, WHY)],
		["crash", () => refundCrashRounds(now, WHY)],
		["vote bets", () => refundVoteBets(now)],
		["rhythm", () => refundRhythmRounds(now, WHY)],
		["mines", () => refundMinesRounds(now, WHY)],
	];
	const failures = new Failures();
	let ended = 0;
	for (const [game, refund] of games) {
		// biome-ignore lint/performance/noAwaitInLoops: one game after the other
		const done = await failures.run(
			{ action: "casino.held_coins_return_failed", game },
			refund
		);
		ended += done ?? 0;
	}
	if (ended > 0 || failures.count > 0) {
		invalidateCoinflipReads();
	}
	failures.throwIfAny("games with Lucky Coins could not be ended");
	return ended;
}

/** The same for the weekly reset: null when a game failed (it is in the log). */
export const tryReturnHeldCoins = (): Promise<number | null> =>
	returnHeldCoins().catch(() => null);
