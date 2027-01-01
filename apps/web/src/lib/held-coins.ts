// Lucky Coins the page must not tell yet (#6313): Plinko and Slide are paid with
// the bet, before the ball lands or the reel stops. The game tells its rounds
// here, so the balance at the top of the site waits for the board as well.
import { useSyncExternalStore } from "react";

/** A round the server answered, and whether its ball or reel has stopped. */
export interface HeldCoins {
	answeredAt: number;
	landed: boolean;
	round: { coins: number; payout: number };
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
	held: readonly HeldCoins[];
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

const NONE: readonly HeldCoins[] = [];
let current = NONE;
const listeners = new Set<() => void>();

/** The rounds of the game on this page; none when the player leaves it. */
export function tellHeldCoins(held: readonly HeldCoins[]) {
	current = held;
	for (const listener of listeners) {
		listener();
	}
}

const subscribe = (listener: () => void) => {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
};
const read = () => current;
const readServer = () => NONE;

export const useHeldCoins = () =>
	useSyncExternalStore(subscribe, read, readServer);
