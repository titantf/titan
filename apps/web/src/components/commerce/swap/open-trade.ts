// The player's Steam trade on the Exchange page: which one is on screen, and
// whether it still waits. Pure rules, tested in open-trade.test.ts.
import { isOpen } from "@/components/tradebot/panel/view";
import type { KeyOrder } from "@/components/tradebot/types";

import { findPair, type Pair } from "./pairs";

/** The order on screen: an open one, or a finished one until it is dismissed. */
export const shownOrder = (order: KeyOrder | null): KeyOrder | null =>
	order && (isOpen(order) || order.status === "fulfilled") ? order : null;

export interface TradePairs {
	/** The pair of the order on screen, or null without one. */
	orderPair: Pair | null;
	/** The pair of an order that is not finished yet, or null. */
	waitingPair: Pair | null;
}

/** `shown` is the bot's order, `desk` the one that staff check. */
export function tradePairs(
	shown: KeyOrder | null,
	desk: { want: "credits" | "gems" } | null
): TradePairs {
	const botPair = shown && findPair(shown.give, shown.product);
	const deskPair = desk && findPair("refined", desk.want);
	return {
		orderPair: botPair ?? deskPair,
		waitingPair: (shown && isOpen(shown) ? botPair : null) ?? deskPair,
	};
}
