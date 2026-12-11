// The order book of an item and the counter orders a new order already
// meets. A buy order meets a sell order when the sold item satisfies the buy
// spec and the bid covers the ask in keys and in metal (the board never
// converts one into the other).

import { ORDER_BOOK_DEPTH } from "@hype/contracts/tf2-trading/classified";
import type { ItemSpec } from "@hype/contracts/tf2-trading/item-spec";
import type { Price } from "@hype/contracts/tf2-trading/price";
import type { Tf2ClassifiedDoc } from "@hype/db";
import type { FieldFilter, UnsetAttributes } from "../items/spec-query";
import { acceptsFilter, satisfiesFilter } from "../items/spec-query";
import { findPosts, LIVE_FILTER } from "../posts/post-store";

/** Lowest asks first; at one price, the oldest order first. */
const ASKS_FIRST = "price.keys price.scrap bumpedAt _id";
/** Highest bids first; at one price, the oldest order first. */
const BIDS_FIRST = "-price.keys -price.scrap bumpedAt _id";

const visibleLive: FieldFilter = { hidden: false, status: LIVE_FILTER };

/** Live sell orders for items that satisfy `spec`, at or under `maxPrice`. */
function asksFor(spec: ItemSpec, maxPrice?: Price): FieldFilter {
	return {
		...visibleLive,
		...satisfiesFilter("item", { filter: spec }),
		intent: "sell",
		...(maxPrice
			? {
					"price.keys": { $lte: maxPrice.keys },
					"price.scrap": { $lte: maxPrice.scrap },
				}
			: {}),
	};
}

/** Live buy orders `spec` would fill, at or over `minPrice`. */
function bidsFor(
	spec: ItemSpec,
	unset: UnsetAttributes,
	minPrice?: Price
): FieldFilter {
	return {
		...visibleLive,
		...acceptsFilter("item", { filter: spec }, unset),
		intent: "buy",
		...(minPrice
			? {
					"price.keys": { $gte: minPrice.keys },
					"price.scrap": { $gte: minPrice.scrap },
				}
			: {}),
	};
}

/**
 * Live counter orders by other traders that `order` already meets, best
 * price first: for a buy order the sell orders it can afford, for a sell order
 * the buy orders that bid at least its ask.
 */
export function findMatches(
	order: Tf2ClassifiedDoc
): Promise<Tf2ClassifiedDoc[]> {
	const others = { ownerId: { $ne: order.ownerId } };
	if (order.intent === "buy") {
		return findPosts<Tf2ClassifiedDoc>(
			"classified",
			{ ...asksFor(order.item.spec, order.price), ...others },
			{ limit: ORDER_BOOK_DEPTH, sort: ASKS_FIRST }
		);
	}
	return findPosts<Tf2ClassifiedDoc>(
		"classified",
		{ ...bidsFor(order.item.spec, "absent", order.price), ...others },
		{ limit: ORDER_BOOK_DEPTH, sort: BIDS_FIRST }
	);
}

/**
 * The order book of an item spec: sell orders for items that satisfy it, and
 * buy orders it would fill (a bid that leaves an attribute open counts for
 * every value of it).
 */
export async function orderBook(
	spec: ItemSpec
): Promise<{ buys: Tf2ClassifiedDoc[]; sells: Tf2ClassifiedDoc[] }> {
	const [buys, sells] = await Promise.all([
		findPosts<Tf2ClassifiedDoc>("classified", bidsFor(spec, "any"), {
			limit: ORDER_BOOK_DEPTH,
			sort: BIDS_FIRST,
		}),
		findPosts<Tf2ClassifiedDoc>("classified", asksFor(spec), {
			limit: ORDER_BOOK_DEPTH,
			sort: ASKS_FIRST,
		}),
	]);
	return { buys, sells };
}
