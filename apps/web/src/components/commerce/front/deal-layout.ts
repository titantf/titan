// Which deal is large and how wide each tile is (#1423). Pure.
import { ITEM_QUALITIES } from "@hype/contracts/items";
import type { ShopFront } from "@hype/contracts/shop-front";

export type Deal = NonNullable<ShopFront["deals"]>["items"][number];

/** Large 2x2, Wide 2x1, Small 1x1. */
export type TileSize = "L" | "S" | "W";

const QUALITIES: readonly string[] = ITEM_QUALITIES;
const rank = (quality: string) => QUALITIES.indexOf(quality);

/** Own picture first, then quality, then discount. */
const better = (a: Deal, b: Deal) =>
	Number(b.ownPicture) - Number(a.ownPicture) ||
	rank(b.quality) - rank(a.quality) ||
	b.sale - a.sale;

/**
 * The deals in shelf order: the one staff pinned (else the best looking one)
 * leads, the rest stay as they came, biggest discount first.
 */
export function orderDeals(items: readonly Deal[]): Deal[] {
	const hero =
		items.find((item) => item.pinned) ?? [...items].sort(better).at(0);
	return hero ? [hero, ...items.filter((item) => item !== hero)] : [];
}

/**
 * The sizes of up to six deals, biggest discount first after the large one:
 * five columns on desktop, four on tablets. The wide tiles go to the biggest
 * discounts.
 */
const LAYOUTS: Record<"desktop" | "tablet", readonly string[]> = {
	desktop: ["", "W", "WW", "WWS", "WSSS", "LWWSS", "LWSSSS"],
	tablet: ["", "W", "WW", "WSS", "SSSS", "LSSSS", "LWSSSS"],
};
/** The wide tile that is drawn after the small ones, by number of deals. */
const WIDE_LAST: Record<keyof typeof LAYOUTS, Record<number, number>> = {
	desktop: { 5: 2 },
	tablet: { 6: 1 },
};

/** The size of tile `index` of `count`; past six deals they are small. */
export function tileSize(
	screen: keyof typeof LAYOUTS,
	count: number,
	index: number
): TileSize {
	const layout = LAYOUTS[screen][Math.min(count, 6)] ?? "";
	return (layout[index] ?? "S") as TileSize;
}

/** Whether tile `index` of `count` closes the shelf instead of keeping its place. */
export const drawnLast = (
	screen: keyof typeof LAYOUTS,
	count: number,
	index: number
): boolean => WIDE_LAST[screen][count] === index;
