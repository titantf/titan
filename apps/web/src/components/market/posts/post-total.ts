// What the two sides of a titan trade post come to at the Market's own prices
// (#1375). Items and credits add up in cents; gems stay gems. Pure.

import type { TradePost, TradePostWant } from "./types";

export interface PostTotal {
	/** Items at their Market price, and credits. */
	cents: number;
	gems: number;
	/** Items the total leaves out: they never sold and are not listed. */
	unpriced: number;
}

type Priced = Pick<TradePostWant, "marketPrice">;

/** Null when no item has a price: the credits and gems already stand there. */
function totalOf(
	items: readonly Priced[],
	credits: number,
	gems: number
): PostTotal | null {
	const priced = items.flatMap(({ marketPrice }) =>
		marketPrice ? [marketPrice.cents] : []
	);
	if (priced.length === 0) {
		return null;
	}
	return {
		cents: priced.reduce((sum, cents) => sum + cents, credits),
		gems,
		unpriced: items.length - priced.length,
	};
}

/** The Has side; an item that left the poster's inventory does not count. */
export const hasTotal = (has: TradePost["has"]): PostTotal | null =>
	totalOf(
		has.items.filter((entry) => !entry.gone),
		has.credits,
		has.gems
	);

/** The Wants side. */
export function wantsTotal(wants: readonly TradePostWant[]): PostTotal | null {
	const amountOf = (kind: TradePostWant["kind"]) =>
		wants
			.filter((want) => want.kind === kind)
			.reduce((sum, want) => sum + (want.amount ?? 0), 0);
	return totalOf(
		wants.filter((want) => want.kind === "item"),
		amountOf("credits"),
		amountOf("gems")
	);
}
