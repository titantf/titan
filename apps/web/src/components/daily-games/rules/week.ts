// The daily coin and the week card. The rule, in the words the page uses:
// one coin a day for signing in; each claimed day stamps the next slot of a
// 7-slot card; the 7th stamp pays the weekly bonus and a new card starts.
// A missed day costs nothing: the card waits. Only "days in a row" starts
// again, and that number is for show.
import type { GameId } from "../types";

export const WEEK_SIZE = 7;
/** Coins the pocket holds, and so the most plays that can be saved up. */
export const MAX_COINS = 3;
export const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

/** The game day of a moment: the UTC date, "2026-11-30". */
export const dayKey = (now: number): string =>
	new Date(now).toISOString().slice(0, 10);

/** The moment the next game day starts (00:00 UTC). */
export const nextResetAt = (now: number): number =>
	(Math.floor(now / DAY_MS) + 1) * DAY_MS;

/** Whole days from one day key to a later one. */
export const daysBetween = (from: string, to: string): number =>
	Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

/** What the server keeps for one player. */
export interface CoinAccount {
	coins: number;
	daysInRow: number;
	lastClaimDay: string | null;
	/** The day `playedGames` belongs to. */
	playedDay: string | null;
	playedGames: GameId[];
	/** Day keys of the current card, oldest first (at most 7). */
	stamps: string[];
	weeksCompleted: number;
}

export const NEW_ACCOUNT: CoinAccount = {
	coins: 0,
	daysInRow: 0,
	lastClaimDay: null,
	playedDay: null,
	playedGames: [],
	stamps: [],
	weeksCompleted: 0,
};

export type ClaimStatus = "claimed" | "pocket-full" | "ready";

export function claimStatus(account: CoinAccount, today: string): ClaimStatus {
	if (account.lastClaimDay === today) {
		return "claimed";
	}
	return account.coins >= MAX_COINS ? "pocket-full" : "ready";
}

/** Days without a claim between the last claim and today. */
export function missedDays(account: CoinAccount, today: string): number {
	if (!account.lastClaimDay || account.lastClaimDay === today) {
		return 0;
	}
	return Math.max(0, daysBetween(account.lastClaimDay, today) - 1);
}

/** The stamps to draw: a full card stays up until the next claim. */
export const cardStamps = (account: CoinAccount, today: string): string[] =>
	account.stamps.length >= WEEK_SIZE && account.lastClaimDay !== today
		? []
		: account.stamps;

export interface ClaimOutcome {
	account: CoinAccount;
	/** The slot that was stamped, 1 to 7. */
	stamp: number;
	/** This was the 7th stamp: pay the weekly bonus. */
	weekComplete: boolean;
}

/** Claims today's coin. Null when it was claimed or the pocket is full. */
export function claimCoin(
	account: CoinAccount,
	today: string
): ClaimOutcome | null {
	if (claimStatus(account, today) !== "ready") {
		return null;
	}
	const inRow =
		account.lastClaimDay && daysBetween(account.lastClaimDay, today) === 1;
	const stamps = [...cardStamps(account, today), today];
	const weekComplete = stamps.length === WEEK_SIZE;
	return {
		account: {
			...account,
			coins: account.coins + 1,
			daysInRow: inRow ? account.daysInRow + 1 : 1,
			lastClaimDay: today,
			stamps,
			weeksCompleted: account.weeksCompleted + (weekComplete ? 1 : 0),
		},
		stamp: stamps.length,
		weekComplete,
	};
}

/** The games played on `today` (yesterday's list no longer counts). */
export const playedToday = (account: CoinAccount, today: string): GameId[] =>
	account.playedDay === today ? account.playedGames : [];

export type PlayStatus = "no-coin" | "ok" | "played-today";

/** Each game takes one coin and can be played once a day. */
export function playStatus(
	account: CoinAccount,
	game: GameId,
	today: string
): PlayStatus {
	if (playedToday(account, today).includes(game)) {
		return "played-today";
	}
	return account.coins > 0 ? "ok" : "no-coin";
}

/** Spends one coin on a game. Null when `playStatus` is not "ok". */
export function spendCoin(
	account: CoinAccount,
	game: GameId,
	today: string
): CoinAccount | null {
	if (playStatus(account, game, today) !== "ok") {
		return null;
	}
	return {
		...account,
		coins: account.coins - 1,
		playedDay: today,
		playedGames: [...playedToday(account, today), game],
	};
}

/** "7 h 12 min", "45 min", "under a minute". Rounds up to the minute. */
export function formatCountdown(ms: number): string {
	if (ms <= MINUTE_MS) {
		return "under a minute";
	}
	const minutes = Math.ceil(ms / MINUTE_MS);
	const hours = Math.floor(minutes / 60);
	const rest = minutes % 60;
	if (hours === 0) {
		return `${rest} min`;
	}
	return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}
