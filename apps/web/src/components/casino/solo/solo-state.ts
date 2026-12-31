// What the pages of Mines, Plinko and Slide work out by themselves (#6313),
// without React: why a bet cannot be placed, what the next gem or a target
// pays, the balance while a ball still falls, and the result in words. The
// result itself always comes from the server.
import {
	MINES_MAX,
	MINES_MIN,
	minesMultiplier,
	minesNextChance,
} from "@hype/contracts/mines-rules";
import {
	PLINKO_PAYS,
	PLINKO_RISK_NAMES,
	type PlinkoRisk,
	plinkoSlot,
} from "@hype/contracts/plinko-rules";
import { slideChance, slideWon } from "@hype/contracts/slide-rules";
import type {
	MinesRound,
	PlinkoRound,
	SlideRound,
	SoloVerification,
} from "@hype/contracts/solo";
import {
	type SoloGame,
	type SoloTable,
	soloLimitError,
	soloPayout,
	soloText,
} from "@hype/contracts/solo-rules";

import { currencyWords } from "@/components/core/currency-words";
import { ROULETTE_CHIPS } from "../roulette/board";

export type SoloRound = MinesRound | PlinkoRound | SlideRound;

/** The same tables and limits as roulette, so the same chips. */
export const SOLO_CHIPS: Record<
	SoloGame,
	Record<SoloTable, readonly number[]>
> = {
	mines: ROULETTE_CHIPS,
	// Plinko is played in tens.
	plinko: { ...ROULETTE_CHIPS, scrap: [10, 20, 30, 40, 50] },
	slide: ROULETTE_CHIPS,
};

/** The numbers of mines with a button of their own. */
export const MINES_PICKS = [1, 3, 5, 10, 24] as const;

const COINS_RE = /^\d{1,7}$/;

/** The coins of a bet, or why it cannot be placed. */
export function readCoins({
	balance,
	game,
	table,
	text,
}: {
	/** Null while it is not known. */
	balance: number | null;
	game: SoloGame;
	table: SoloTable;
	text: string;
}): { coins: number; error: null } | { error: string } {
	const typed = text.trim();
	if (!COINS_RE.test(typed)) {
		return { error: "Enter how many lucky coins you bet." };
	}
	const coins = Number(typed);
	const limit = soloLimitError(game, table, coins);
	if (limit) {
		return { error: limit };
	}
	if (balance !== null && coins > balance) {
		return { error: "You do not have enough lucky coins for that." };
	}
	return { coins, error: null };
}

/** The typed coins for a preview; 0 when they are no number. */
export const coinsOf = (text: string): number =>
	COINS_RE.test(text.trim()) ? Number(text.trim()) : 0;

const MINES_RE = /^\d{1,2}$/;

/** The typed number of mines; null when there is no such round. */
export function readMines(text: string): number | null {
	const typed = text.trim();
	const mines = MINES_RE.test(typed) ? Number(typed) : 0;
	return mines >= MINES_MIN && mines <= MINES_MAX ? mines : null;
}

/** 0.4865 as "48.65%", 0.8 as "80%". */
export function percentText(chance: number): string {
	const percent = chance * 100;
	return `${Number(percent.toFixed(percent < 10 ? 2 : 1))}%`;
}

export interface MinesStep {
	/** The chance that the next tile is a gem. */
	chance: number;
	/** What a cash-out pays with one gem more. */
	next: { multiplier: number; payout: number };
	/** What a cash-out pays now. */
	now: { multiplier: number; payout: number };
}

/** Where a player stands with `gems` found. */
export function minesStep(
	coins: number,
	mines: number,
	gems: number
): MinesStep {
	const at = (found: number) => {
		const multiplier = minesMultiplier(mines, found);
		return { multiplier, payout: soloPayout(coins, multiplier) };
	};
	return {
		chance: minesNextChance(mines, gems),
		next: at(gems + 1),
		now: at(gems),
	};
}

/** What the best slot pays for this bet. */
export const plinkoBest = (coins: number, risk: PlinkoRisk): number =>
	soloPayout(coins, Math.max(...PLINKO_PAYS[risk]));

/** The chance of a target, and what the bet wins on top of itself. */
export const slideOdds = (coins: number, target: number) => ({
	chance: slideChance(target),
	profit: soloPayout(coins, target) - coins,
});

/** A round the server answered, and whether its ball or reel has stopped. */
export interface HeldRound<Round extends SoloRound> {
	answeredAt: number;
	landed: boolean;
	round: Round;
}

/**
 * The balance to show while rounds are drawn. A bet leaves it at once and its
 * win comes in when the ball has landed. `balance` was read at `readAt`: with
 * the rounds answered before, without those after.
 */
export function shownBalance({
	balance,
	held,
	readAt,
	waiting,
}: {
	balance: number;
	held: readonly HeldRound<SoloRound>[];
	readAt: number;
	/** Coins of bets that have no answer yet. */
	waiting: number;
}): number {
	let shown = balance - waiting;
	for (const { answeredAt, landed, round } of held) {
		if (answeredAt >= readAt) {
			shown += (landed ? round.payout : 0) - round.coins;
		} else if (!landed) {
			shown -= round.payout;
		}
	}
	return Math.max(0, shown);
}

/** What stands in the list of last rounds, in hundredths. */
export function roundMark(round: SoloRound): {
	multiplier: number;
	won: boolean;
} {
	return "target" in round
		? { multiplier: round.result, won: slideWon(round.result, round.target) }
		: { multiplier: round.multiplier, won: round.payout > round.coins };
}

const coinWords = (amount: number) => currencyWords("luckycoins", amount);

const gemWords = (gems: number) => (gems === 1 ? "1 gem" : `${gems} gems`);

function minesResult({ coins, gems, hit, multiplier }: MinesRound) {
	if (hit !== null) {
		const after =
			gems.length === 0
				? "with your first tile"
				: `after ${gemWords(gems.length)}`;
		return `You hit a mine ${after}. Your bet of ${coinWords(coins)} is gone.`;
	}
	return gems.length === 0
		? `You took back your bet of ${coinWords(coins)}.`
		: `${gemWords(gems.length)} at ${soloText(multiplier)}.`;
}

function slideResultWords({ result, target }: SlideRound) {
	const stopped = `It stopped at ${soloText(result)}`;
	const aim = `your target of ${soloText(target)}`;
	return slideWon(result, target)
		? `${stopped} and reached ${aim}.`
		: `${stopped}, below ${aim}.`;
}

/** The coins to tell with a result: none for a loss or a bet given back. */
export function paidCoins(round: SoloRound): number | null {
	const back =
		round.status === "refunded" || ("gems" in round && round.gems.length === 0);
	return back || round.payout === 0 ? null : round.payout;
}

/** How a round ended, without the coins it paid. */
export function endText(round: SoloRound): string {
	if (round.status === "refunded") {
		return "Your bet was given back.";
	}
	if ("gems" in round) {
		return minesResult(round);
	}
	if ("target" in round) {
		return slideResultWords(round);
	}
	return `The ball paid ${soloText(round.multiplier)}.`;
}

/** The end of a round with its coins, for the rounds before this visit. */
export function resultText(round: SoloRound): string {
	const paid = paidCoins(round);
	const end = endText(round);
	return paid === null ? end : `${end} You got ${coinWords(paid)}.`;
}

/** What the player chose for a round, in a few words, for the history. */
export function choiceText(round: SoloRound): string {
	if ("gems" in round) {
		const mines = round.mines === 1 ? "1 mine" : `${round.mines} mines`;
		return `${mines}, ${gemWords(round.gems.length)} found`;
	}
	if ("target" in round) {
		return `Target ${soloText(round.target)}`;
	}
	return `${PLINKO_RISK_NAMES[round.risk]} risk`;
}

/** The text in a round's hash, read out for the page that checks it. */
export function fairResultText({
	game,
	mines,
	result,
}: Pick<SoloVerification, "game" | "mines" | "result">): string {
	const numbers = result.split(",").map(Number);
	switch (game) {
		case "mines": {
			// The first tiles of the order are the mines.
			const tiles = numbers.slice(0, mines ?? 0).sort((a, b) => a - b);
			return `${tiles.length === 1 ? "Mine on tile" : "Mines on the tiles"} ${tiles.join(", ")}`;
		}
		case "plinko":
			return `Slot ${plinkoSlot(numbers) + 1} of ${numbers.length + 1} from the left`;
		default:
			return `Stopped at ${soloText(Number(result))}`;
	}
}
