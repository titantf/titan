// What the poker table says, on the page and to a screen reader (#848). Free
// of React, so words.test.ts can read every sentence.
import { cardName } from "@hype/contracts/blackjack-rules";
import type { PokerEnded, PokerSeat, PokerView } from "@hype/contracts/poker";
import { rankHand, rankText } from "@hype/contracts/poker-ranks";
import {
	POKER_LIMITS,
	POKER_MISSES,
	POKER_SEATS,
	POKER_TABLE_NAMES,
	type PokerOptions,
	type PokerTable,
} from "@hype/contracts/poker-rules";

import { currencyWords } from "@/components/core/currency-words";
import { formatNumber } from "@/lib/format";
import {
	isLive,
	ownOptions,
	type PokerWinner,
	readyCount,
	seatAt,
	winnersOf,
} from "./table-state";

/** An amount in words: "120 lucky coins". */
export type CoinWords = (coins: number) => string;

const luckyCoinWords: CoinWords = (coins) => currencyWords("luckycoins", coins);

/** "1 practice coin", "1,000 practice coins": the free ones, worth nothing. */
export const practiceCoinWords: CoinWords = (coins) =>
	`${formatNumber(coins)} practice ${coins === 1 ? "coin" : "coins"}`;

/** "Scrap hand 12". */
export const handName = (table: PokerTable, number: number): string =>
	`${POKER_TABLE_NAMES[table]} hand ${number}`;

export const nameOf = (seat: PokerSeat | null): string =>
	seat?.user?.name || "A player";

const spoken = (cards: readonly string[]): string =>
	cards.map(cardName).join(", ");

/** What the cards of a player are worth; "" before the flop. */
export function worthOf(
	cards: readonly string[],
	board: readonly string[]
): string {
	const rank = cards.length > 0 ? rankHand([...cards, ...board]) : null;
	return rank ? rankText(rank) : "";
}

/** What goes before the coins: "Bet", "Raise to" or "All in". */
export function raiseLabel(
	to: number,
	{ max }: PokerOptions,
	high: number
): string {
	if (to === max) {
		return "All in";
	}
	return high === 0 ? "Bet" : "Raise to";
}

/* -------------------------------- the chairs ------------------------------ */

/** What a chair says under the coins; null when there is nothing to say. */
export function seatWords(seat: PokerSeat, playing: boolean): string | null {
	const { hand, out, stack } = seat;
	if (playing && hand) {
		if (hand.folded) {
			return "Folded";
		}
		return stack === 0 ? "All in" : null;
	}
	if (stack === 0) {
		return "Out of coins";
	}
	if (out) {
		return "Sitting out";
	}
	return playing ? "In from the next hand" : null;
}

/* -------------------------------- the clock ------------------------------- */

/** The line on the table. `left`: seconds, null while no clock runs. */
export function statusWords(view: PokerView, left: number | null): string {
	const { mine, round } = view;
	const seconds = left === null || left === 0 ? null : `${left} s`;
	if (!round.playing) {
		if (round.seats.length === 0) {
			return "Every chair is free";
		}
		if (left === null || readyCount(round.seats) < 2) {
			return "Waiting for a second player";
		}
		return seconds ? `Cards in ${seconds}` : "Dealing the cards";
	}
	if (round.turn === null) {
		return "The hand is over";
	}
	const who =
		round.turn === mine
			? "Your turn"
			: `${nameOf(seatAt(round.seats, round.turn))} plays`;
	return seconds ? `${who}, ${seconds}` : `${who}, time is up`;
}

/** What the bar says while the viewer has nothing to decide. */
export function waitWords(view: PokerView): string {
	const { mine, round, table } = view;
	const seat = seatAt(round.seats, mine);
	if (!seat) {
		return "";
	}
	if (round.playing && isLive(seat)) {
		return seat.stack === 0
			? "You are all in. The cards decide."
			: "Your turn comes soon.";
	}
	if (seat.stack === 0) {
		return "Your coins are gone. Add some to play on.";
	}
	if (seat.out) {
		return "You sit out. Your chair is kept for 10 minutes.";
	}
	if (round.playing) {
		return seat.hand
			? "You folded. The next hand comes soon."
			: `You are dealt in with the next hand and pay the big blind of ${POKER_LIMITS[table].big}.`;
	}
	return readyCount(round.seats) < 2
		? "The cards come when a second player sits down."
		: "The next hand is about to start.";
}

/** What the bar says to a viewer without a chair. */
export function visitorWords(
	{ round }: PokerView,
	{
		lost,
		picked,
		signedIn,
	}: { lost: boolean; picked: number | null; signedIn: boolean }
): string {
	if (!signedIn) {
		return "Sign in to take a chair.";
	}
	if (lost) {
		return `You no longer have a chair at this table. You left it on another page, or it was given away after ${POKER_MISSES} missed hands in a row or 10 minutes out. Your lucky coins went back to your wallet.`;
	}
	if (round.seats.length >= POKER_SEATS) {
		return "Every chair is taken. Try another table.";
	}
	return picked === null
		? "Pick a free chair to sit down."
		: "Somebody took that chair. Pick another one.";
}

/* -------------------------------- the result ------------------------------ */

/** "Flush, ace high", or why no card was shown. */
export const winnerWords = ({ rank }: PokerWinner): string =>
	rank ? rankText(rank) : "Everybody else folded";

function endNews(
	ended: PokerEnded,
	mine: PokerSeat | null,
	coinWords: CoinWords
): string {
	const own = mine?.user?.id;
	return winnersOf(ended)
		.map((winner) => {
			const won = coinWords(winner.payout);
			const who =
				own && winner.seat.user?.id === own
					? `You win ${won}`
					: `${nameOf(winner.seat)} wins ${won}`;
			return `${who}. ${winnerWords(winner)}.`;
		})
		.join(" ");
}

/* ------------------------------ screen readers ---------------------------- */

/** What the player who had the turn did, from the two answers around it. */
function playNews(
	{ round: before }: PokerView,
	{ round }: PokerView,
	coinWords: CoinWords
): string {
	const old = seatAt(before.seats, before.turn);
	const now = seatAt(round.seats, before.turn);
	if (!(old?.hand && now?.hand) || old.hand.folded) {
		return "";
	}
	const who = nameOf(now);
	if (now.hand.folded) {
		return `${who} folds.`;
	}
	const added = now.hand.coins - old.hand.coins;
	if (added === 0) {
		return `${who} checks.`;
	}
	if (now.hand.bet > before.high) {
		const word = before.high === 0 ? "bets" : "raises to";
		return `${who} ${word} ${coinWords(now.hand.bet)}.`;
	}
	return `${who} calls ${coinWords(added)}.`;
}

function turnNews(
	view: PokerView,
	cards: readonly string[],
	coinWords: CoinWords
): string {
	const { mine, round } = view;
	if (round.turn === null) {
		return "";
	}
	if (round.turn !== mine) {
		return `${nameOf(seatAt(round.seats, round.turn))} plays.`;
	}
	const call = ownOptions(view)?.call ?? 0;
	const own = cards.length > 0 ? ` You have ${spoken(cards)}.` : "";
	const cost = call > 0 ? `A call costs ${coinWords(call)}.` : "You can check.";
	return `Your turn.${own} ${cost}`;
}

/**
 * What changed between two answers, for a screen reader; "" when nothing did.
 * `cards` are the viewer's own two cards, or empty; `coinWords` says an amount.
 */
export function tableNews(
	before: PokerView,
	after: PokerView,
	cards: readonly string[],
	coinWords: CoinWords = luckyCoinWords
): string {
	const { last, mine, round } = after;
	if (last && last.number !== before.last?.number) {
		return endNews(last, seatAt(last.seats, mine ?? before.mine), coinWords);
	}
	const goesOn = before.round.playing && round.number === before.round.number;
	if (!round.playing || (goesOn && round.step === before.round.step)) {
		return "";
	}
	const parts: string[] = [];
	if (goesOn) {
		if (before.round.turn !== before.mine) {
			parts.push(playNews(before, after, coinWords));
		}
		if (round.board.length > before.round.board.length) {
			parts.push(`On the table: ${spoken(round.board)}.`);
		}
	} else {
		parts.push("The cards are dealt.");
	}
	parts.push(turnNews(after, cards, coinWords));
	return parts.filter(Boolean).join(" ");
}
