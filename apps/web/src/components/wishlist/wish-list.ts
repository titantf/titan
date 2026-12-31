// What the pages of a wishlist work out from its rows (#4987).
import type {
	PlayerWishlist,
	Wish,
	WishlistAudience,
	WishMine,
} from "@hype/contracts/wishlist";

import { isOnSale } from "@/components/commerce/sale-block";

/** The words of the setting, the same ones as on the settings page. */
export const AUDIENCE_LABELS: Record<WishlistAudience, string> = {
	everyone: "Everyone",
	friends: "Friends only",
	private: "Only me",
};

/** One row of another player's list. */
export type PlayerWish = PlayerWishlist["items"][number];

/** What the windows show of an item: a wish and a book's place both have it. */
export type WishItem = Pick<
	PlayerWish["item"],
	"id" | "image" | "name" | "quality"
> &
	Partial<Pick<PlayerWish["item"], "colouredName" | "effect">>;

/** An item and the ways the viewer can get it to a player. */
export interface WishOption extends Pick<PlayerWish, "mine" | "shop"> {
	item: WishItem;
}

/** The player a wish belongs to. */
export interface WishPlayer {
	avatar: string | null;
	id: string;
	name: string;
	steamId: string;
}

export const WISH_FILTERS = ["all", "spare", "shop", "book"] as const;
export type WishFilter = (typeof WISH_FILTERS)[number];

export const WISH_FILTER_LABELS: Record<WishFilter, string> = {
	all: "All",
	book: "Collection book",
	shop: "In the shop",
	spare: "You have a spare",
};

/** Whether a row belongs under a filter. */
export function underFilter(wish: PlayerWish, filter: WishFilter): boolean {
	switch (filter) {
		case "spare":
			return wish.mine !== null;
		case "shop":
			return isOnSale(wish.shop);
		case "book":
			return wish.fillsBook;
		default:
			return true;
	}
}

/** The filters that would show something, with how many rows. */
export function filterCounts(
	items: readonly PlayerWish[]
): { count: number; filter: WishFilter }[] {
	return WISH_FILTERS.map((filter) => ({
		count: items.filter((wish) => underFilter(wish, filter)).length,
		filter,
	})).filter(({ count, filter }) => filter === "all" || count > 0);
}

/**
 * What the viewer can do for this player: the strong part of the line names
 * the spare copies, the rest what the shop sells besides.
 */
export function giveLine(items: readonly PlayerWish[]): {
	rest: string;
	strong: string;
} {
	const spares = items.filter((wish) => wish.mine !== null).length;
	const gifts = items.filter(
		(wish) => !wish.mine && isOnSale(wish.shop)
	).length;
	const all = `${items.length} ${items.length === 1 ? "item" : "items"}`;
	if (spares > 0) {
		return {
			rest: gifts > 0 ? `and can gift ${gifts} more` : "",
			strong: `You have spares of ${spares} of these`,
		};
	}
	return {
		rest: gifts > 0 ? `${all}. You can gift ${gifts} of these.` : all,
		strong: "",
	};
}

/** The rows in the order of `ids`; a row it does not name stays at the end. */
export function inOrder<T extends Pick<Wish, "item">>(
	items: readonly T[],
	ids: readonly string[]
): T[] {
	const place = new Map(ids.map((id, i) => [id, i]));
	const at = ({ item }: T) => place.get(item.id) ?? ids.length;
	return [...items].sort((a, b) => at(a) - at(b));
}

/**
 * `ids` with an item back on the list: after the nearest one that was above it
 * in `before`, else over the nearest one below it. Moves made since then stay.
 */
export function putBack(
	ids: readonly string[],
	id: string,
	before: readonly string[]
): string[] {
	const rest = ids.filter((one) => one !== id);
	const was = before.indexOf(id);
	const above = before.slice(0, was).findLast((one) => rest.includes(one));
	const below = before.slice(was + 1).find((one) => rest.includes(one));
	let at = 0;
	if (above !== undefined) {
		at = rest.indexOf(above) + 1;
	} else if (below !== undefined) {
		at = rest.indexOf(below);
	}
	return [...rest.slice(0, at), id, ...rest.slice(at)];
}

/**
 * Sends an order, unless a later one takes its place now or within a moment: a
 * held arrow key makes thirty a second, the server takes sixty a minute.
 */
export async function sendLast<T>(
	send: () => Promise<T>,
	replaced: () => boolean,
	waitMs = 250
): Promise<T | null> {
	if (!replaced()) {
		await new Promise((done) => {
			setTimeout(done, waitMs);
		});
	}
	return replaced() ? null : send();
}

/**
 * The window to show once an offer is sent: the one it came from closes.
 * Another one can be open by the time the answer is here, and it stays.
 */
export function afterOffer<
	T extends { kind: string; wish: Pick<WishOption, "item"> },
>(now: T | null, kind: T["kind"], itemId: string): T | null {
	if (now === null) {
		return null;
	}
	return now.kind === kind && now.wish.item.id === itemId ? null : now;
}

/** "-20%", or null while the shop asks the full price. */
export function saleLabel(
	shop: Pick<NonNullable<Wish["shop"]>, "sale"> | null
): string | null {
	const percent = Math.round((shop?.sale ?? 0) * 100);
	return percent > 0 ? `-${percent}%` : null;
}

/** "You have 2 of these". */
export const spareLabel = ({ spare }: Pick<WishMine, "spare">): string =>
	`You have ${spare} of these`;

/** "NightOwl's wishlist". */
export const ofPlayer = (name: string, what: string): string =>
	`${name}'s ${what}`;
