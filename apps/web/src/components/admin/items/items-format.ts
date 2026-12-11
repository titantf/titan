// Small pure helpers of the staff Items pages: how names, prices and states
// read. No React here, so the list and the editor share one wording.
import { plainText } from "@hype/contracts/colour-codes";

import type { Tone } from "@/components/admin/kit/status-pill";
import { formatCredits, formatNumber } from "@/lib/format";

const ESCAPED_NEWLINE = /\\n/gu;
const ESCAPED_CR = /\\r/gu;
const GEM_PRICED = /exppack|plus/iu;
const HEX_SIX = /^[0-9A-Fa-f]{6}$/u;

/** The name without in-game colour codes ("#FF0000Red" reads "Red"). */
export const cleanItemName = (name: string): string => plainText(name).trim();

/** A stored description as players read it (old rows hold a literal "\n"). */
export const cleanItemText = (text: string): string =>
	text
		.replace(ESCAPED_NEWLINE, "\n")
		.replace(ESCAPED_CR, "")
		.replaceAll("''", "'");

/** EXP packs and Titan Plus gifts are sold for gems, everything else for credits. */
export const isGemPriced = (fn: string): boolean => GEM_PRICED.test(fn);

/** "$12.34", or "250 gems" for gem-priced items. */
export const priceLabel = (price: number, fn: string): string =>
	isGemPriced(fn) ? `${formatNumber(price)} gems` : formatCredits(price);

/** 0.25 reads "25%". */
export const percentLabel = (fraction: number): string =>
	`${Math.round(fraction * 10_000) / 100}%`;

export interface StateInfo {
	hint: string;
	label: string;
	tone: Tone;
}

/** The pill of an item: where it stands for players. */
export function stateInfo(item: {
	sale: number;
	state: "shop" | "hidden" | "retired";
}): StateInfo {
	if (item.state === "retired") {
		return {
			hint: "Not sold and not dropped. Copies players own still work.",
			label: "Retired",
			tone: "bad",
		};
	}
	if (item.state === "hidden") {
		return {
			hint: "Price 0: not in the shop and not in plain chests.",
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
