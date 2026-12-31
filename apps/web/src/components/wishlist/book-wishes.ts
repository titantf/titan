// What the wishlist adds to a collection book (#4987): in your own the hearts
// of the missing items, in a friend's the empty places you can fill.
import type { BookGaps } from "@hype/contracts/wishlist";

import { isOnSale } from "@/components/commerce/sale-block";
import type { CollectionItem } from "@/components/inventory/types";
import { countLabel, formatNumber } from "@/lib/format";

import type { WishOption } from "./wish-list";
import type { WishAct } from "./wish-windows";

export type BookGap = BookGaps["gaps"][number];

export type BookWishes =
	| {
			/** The items on your wishlist. */
			ids: ReadonlySet<string>;
			kind: "own";
			/** How many more fit on it. */
			left: number;
	  }
	| {
			gaps: ReadonlyMap<string, BookGap>;
			kind: "friend";
			onAct: (act: WishAct) => void;
	  };

/** Neither in the book nor in the inventory. */
export const isMissing = (item: CollectionItem): boolean =>
	!(item.owned || item.available || (item.ownership?.now ?? 0) > 0);

/** The missing items of a section that are not on the wishlist yet. */
export const notWished = (
	items: readonly CollectionItem[],
	ids: ReadonlySet<string>
): number =>
	items.filter((item) => isMissing(item) && !ids.has(item.itemId)).length;

/** Under "Add 12 missing to wishlist", when they do not all fit. */
export function fitLine(missing: number, left: number): string | null {
	if (missing <= left) {
		return null;
	}
	return left > 0
		? `The first ${formatNumber(left)} fit on your wishlist.`
		: `Your wishlist is full. ${countLabel(missing, "missing item")} of this section ${missing === 1 ? "is" : "are"} not on it.`;
}

/** What the button did. */
export const addedLine = (added: number): string =>
	added > 0
		? `Added ${countLabel(added, "item")} to your wishlist.`
		: "They are on your wishlist already.";

/** What a friend misses of a section and you can get them: spares first. */
export function sectionGaps(
	items: readonly CollectionItem[],
	gaps: ReadonlyMap<string, BookGap>
): WishOption[] {
	const options = items.flatMap(
		({ image, itemId, name, owned, quality }): WishOption[] => {
			const gap = owned ? undefined : gaps.get(itemId);
			return gap && (gap.mine || isOnSale(gap.shop))
				? [
						{
							item: { id: itemId, image, name, quality },
							mine: gap.mine,
							shop: gap.shop,
						},
					]
				: [];
		}
	);
	return options.sort(
		(a, b) => Number(b.mine !== null) - Number(a.mine !== null)
	);
}

/** "You can fill 3 gaps" and "2 with your spares". */
export function gapWords(options: readonly WishOption[]): {
	line: string;
	title: string;
} {
	const spares = options.filter(({ mine }) => mine !== null).length;
	return {
		line:
			spares > 0
				? `${formatNumber(spares)} with your ${spares === 1 ? "spare" : "spares"}`
				: "All from the shop",
		title: `You can fill ${countLabel(options.length, "gap")}`,
	};
}

/** The line under a tile, `good` for one you can give away. */
export function tileLine(
	item: CollectionItem,
	wishes: BookWishes | null
): { good: boolean; text: string } | null {
	if (wishes?.kind === "own" && isMissing(item)) {
		if (wishes.ids.has(item.itemId)) {
			return { good: false, text: "On your wishlist" };
		}
		// One they had before says "0 now" already.
		return item.ownership ? null : { good: false, text: "Missing" };
	}
	const gap =
		wishes?.kind === "friend" && !item.owned
			? wishes.gaps.get(item.itemId)
			: undefined;
	if (gap?.mine) {
		return { good: true, text: `You have ${formatNumber(gap.mine.spare)}` };
	}
	return gap && isOnSale(gap.shop)
		? { good: false, text: "In the shop" }
		: null;
}
