/**
 * titan.tf's own products that carry the Titan mark: the Titan+ Access Pass
 * and the gift cards. On the old site they shared two legacy pictures
 * (`giftcards.png` for every value, `titanplus_accesspass.png`) with the old
 * wordmark; they are drawn now (brand-card-art.tsx), one material per product
 * and per gift card value.
 *
 * Shop, gift and inventory rows send only `image` and `name`, so the product
 * is found from the legacy picture and the value from the name ("$25 Gift
 * Card"), the way the legacy rules read it from `Item_Gift<N>`.
 */

/** The material a card is made of. */
export type BrandMaterial =
	| "blue"
	| "yellow"
	| "red"
	| "green"
	| "steel"
	| "gold"
	| "obsidian"
	| "holo";

export type BrandCardSpec =
	| { kind: "plus" }
	/** `value` in whole dollars; null for a card with no value on it. */
	| { kind: "gift"; material: BrandMaterial; value: number | null };

/** "https://cdn/assets/images/…", "/assets/images/…" and "images/…" all match. */
const LEADING = /^(?:https?:\/\/[^/]+)?\/*(?:assets\/)?/;
const GIFT_IMAGE = "images/items/giftcards.png";
const PLUS_IMAGE = "images/items/titanplus_accesspass.png";
const DOLLARS = /\$\s?([\d,]+)/;
const GIFT_FN = /^Item_Gift(\d+)$/;

/**
 * One material per value, up the ladder: TF2's four paints for the small
 * cards, then brushed steel, brushed gold, obsidian and the 2026 foil. A
 * value between two steps takes the lower one.
 */
const LADDER: readonly [number, BrandMaterial][] = [
	[1000, "holo"],
	[500, "obsidian"],
	[200, "gold"],
	[100, "steel"],
	[50, "green"],
	[25, "red"],
	[10, "yellow"],
	[0, "blue"],
];

export function giftMaterial(value: number | null): BrandMaterial {
	if (value === null) {
		return "blue";
	}
	return LADDER.find(([min]) => value >= min)?.[1] ?? "blue";
}

/** The gift card value in a name ("$25 Gift Card") or function (Item_Gift25). */
export function giftValue(
	name: string | null | undefined,
	fn?: string | null
): number | null {
	const byFn = fn ? GIFT_FN.exec(fn) : null;
	const raw = byFn?.[1] ?? (name ? DOLLARS.exec(name)?.[1] : undefined);
	if (!raw) {
		return null;
	}
	const value = Number.parseInt(raw.replaceAll(",", ""), 10);
	return Number.isFinite(value) && value > 0 ? value : null;
}

export function giftSpec(value: number | null): BrandCardSpec {
	return { kind: "gift", material: giftMaterial(value), value };
}

/** The drawn card for an item, or null when it is not one of ours. */
export function brandCardOf(
	image: string | null | undefined,
	name: string | null | undefined,
	fn?: string | null
): BrandCardSpec | null {
	const path = image ? image.replace(LEADING, "") : "";
	if (path === PLUS_IMAGE || fn === "Item_GiftPlus") {
		return { kind: "plus" };
	}
	if (path === GIFT_IMAGE || (fn && GIFT_FN.test(fn))) {
		return giftSpec(giftValue(name, fn));
	}
	return null;
}

/**
 * Still pictures of the cards (public/art/brand-cards, PNG and SVG), for
 * places that show a plain image: battle pass rewards, share images, lists.
 * Each value sold has its own; any other value gets the card with no amount.
 */
const STILLS = "/art/brand-cards";
const STILL_VALUES = new Set([1, 5, 10, 25, 50, 100, 200, 500, 1000]);
export const BRAND_CARD_STILLS = {
	gift: `${STILLS}/gift-card.png`,
	plus: `${STILLS}/titan-plus-pass.png`,
} as const;

/**
 * The still for a legacy picture, or null when it is not one of ours. Pass
 * the item's name ("$25 Gift Card") to get that value's card.
 */
export function brandCardStill(
	image: string | null | undefined,
	name?: string | null
): string | null {
	const path = image ? image.replace(LEADING, "") : "";
	if (path === PLUS_IMAGE) {
		return BRAND_CARD_STILLS.plus;
	}
	if (path === GIFT_IMAGE) {
		const value = giftValue(name);
		return value !== null && STILL_VALUES.has(value)
			? `${STILLS}/gift-card-${value}.png`
			: BRAND_CARD_STILLS.gift;
	}
	return null;
}

/**
 * How a card shows at `size` CSS pixels. `flat`: only its still picture. A
 * `tile`: the still until a mouse is on it, as nothing on a card at rest moves
 * there. `large`: drawn when it is near the screen. A drawing is 32 KB of HTML
 * that came 9 to 19 seconds after the page on a slow phone (#1459).
 */
export function cardPlace(size: number): "flat" | "tile" | "large" {
	if (size <= 56) {
		return "flat";
	}
	return size <= 160 ? "tile" : "large";
}

/**
 * Whether a card is drawn with the page. Only where the card is what the page
 * is about: in a tile that comes first, its still is the picture to have early,
 * and the drawing took its place seconds later (#1459).
 */
export function drawnWithPage(
	place: "tile" | "large" | "flat",
	{ hasStill, priority }: { hasStill: boolean; priority: boolean }
): boolean {
	return priority && !(place === "tile" && hasStill);
}

/** The still of a card, or null for a value that has none. */
export function cardStill(spec: BrandCardSpec | null): string | null {
	if (!spec) {
		return null;
	}
	if (spec.kind === "plus") {
		return BRAND_CARD_STILLS.plus;
	}
	if (spec.value === null) {
		return BRAND_CARD_STILLS.gift;
	}
	return STILL_VALUES.has(spec.value)
		? `${STILLS}/gift-card-${spec.value}.png`
		: null;
}

const CODE_CREDIT = /^\$([\d,]+(?:\.\d+)?)$/;
const CODE_PLUS = /^(\d+) Month\(s\) Titan Plus$/;

/**
 * The card a redeemed code's reward stands for: "$25" is a gift card, "2
 * Month(s) Titan Plus" a Titan+ pass (server: rewardText in coupons.ts).
 * Null for anything else (gems), which keeps the plain toast.
 */
export function codeRewardCard(
	reward: string
): { spec: BrandCardSpec; title: string } | null {
	const credit = CODE_CREDIT.exec(reward.trim());
	if (credit?.[1]) {
		const amount = Number.parseFloat(credit[1].replaceAll(",", ""));
		const whole = Number.isInteger(amount) && amount > 0 ? amount : null;
		return { spec: giftSpec(whole), title: `${reward.trim()} added` };
	}
	const plus = CODE_PLUS.exec(reward.trim());
	if (plus?.[1]) {
		const months = Number.parseInt(plus[1], 10);
		return {
			spec: { kind: "plus" },
			title: `Titan+ for ${months} ${months === 1 ? "month" : "months"}`,
		};
	}
	return null;
}

/** The value as printed, like the item's own name: $5, $1000. */
export function valueLabel(value: number): string {
	return `$${value}`;
}
