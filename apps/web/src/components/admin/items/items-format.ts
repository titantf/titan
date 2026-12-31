// Small pure helpers of the staff Items pages: how names, prices and states
// read. No React here, so the list and the editor share one wording.
import { plainText } from "@hype/contracts/colour-codes";
import {
	OTHER_SHOP_CURRENCIES,
	type ShopCurrency,
} from "@hype/contracts/shop-currency";
import type { StaffItemValues } from "@hype/contracts/staff-item-registry";
import type { StaffItemRow } from "@hype/contracts/staff-items";

import type { Tone } from "@/components/admin/kit/status-pill";
import { formatCredits, formatNumber } from "@/lib/format";
import { itemDescriptionText } from "@/lib/item-description";

const GEM_PRICED = /exppack|plus/i;
const HEX_SIX = /^[0-9A-Fa-f]{6}$/;

/** The name without in-game colour codes ("#FF0000Red" reads "Red"). */
export const cleanItemName = (name: string): string => plainText(name).trim();

/** A stored description as players read it (old rows hold a literal "\n"). */
export const cleanItemText = (text: string): string =>
	itemDescriptionText(text).replaceAll("''", "'");

/**
 * Stored values as the editor's fields hold them: a legacy written "\n" in
 * the description is a real line break in the textarea, so staff see and
 * keep the lines instead of editing backslashes (#1257). Unchanged text
 * still compares equal, so opening an item marks nothing as changed.
 */
export const editableItemValues = (
	values: StaffItemValues
): StaffItemValues => {
	const description = itemDescriptionText(values.description);
	return description === values.description
		? values
		: { ...values, description };
};

/** EXP packs and Titan Plus gifts are sold for gems, everything else for credits. */
export const isGemPriced = (fn: string): boolean => GEM_PRICED.test(fn);

/** What the shop asks before a sale, in the item's own currency (#233). */
export function askedPrice({
	currency,
	currencyPrice,
	function: fn,
	price,
}: Pick<
	StaffItemValues,
	"currency" | "currencyPrice" | "function" | "price"
>): { amount: number; currency: ShopCurrency } {
	const other = OTHER_SHOP_CURRENCIES.find((one) => one === currency);
	return other
		? { amount: currencyPrice, currency: other }
		: { amount: price, currency: isGemPriced(fn) ? "gems" : "credits" };
}

/** "$12.34 credits", or "250 gems" for gem-priced items. */
export const priceLabel = (price: number, fn: string): string =>
	isGemPriced(fn)
		? `${formatNumber(price)} gems`
		: formatCredits(price, { unit: true });

/** 0.25 reads "25%". */
export const percentLabel = (fraction: number): string =>
	`${Math.round(fraction * 10_000) / 100}%`;

export interface StateInfo {
	hint: string;
	label: string;
	tone: Tone;
}

/** The pill of an item: where it stands for players. */
export function stateInfo(
	item: Pick<StaffItemRow, "sale" | "saleWindow" | "state">
): StateInfo {
	if (item.state === "retired") {
		return {
			hint: "Not sold and not dropped. Copies players own still work.",
			label: "Retired",
			tone: "bad",
		};
	}
	if (item.saleWindow === "ended") {
		return {
			hint: "Its last day in the shop is over.",
			label: "No longer sold",
			tone: "neutral",
		};
	}
	if (item.saleWindow === "soon") {
		return {
			hint: "Its first day in the shop has not come.",
			label: "Not sold yet",
			tone: "neutral",
		};
	}
	if (item.state === "hidden") {
		return {
			hint: "Not sold in the shop and not in plain chests.",
			label: "Hidden",
			tone: "neutral",
		};
	}
	return item.sale > 0
		? {
				hint: "Sold in the shop at a reduced price.",
				label: `On sale, ${percentLabel(item.sale)} off`,
				tone: "accent",
			}
		: { hint: "Sold in the shop.", label: "In the shop", tone: "good" };
}

/** A 6 digit hex colour with "#", or null when the text is not one. */
export function hexColor(value: string | undefined): string | null {
	const text = (value ?? "").trim().replace("#", "");
	return HEX_SIX.test(text) ? `#${text.toUpperCase()}` : null;
}
