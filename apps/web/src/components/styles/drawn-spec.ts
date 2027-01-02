// The colours a copy is drawn in with the styles its owner picked (#1678).
// Apart from ./style-look, which also knows the titles with a gradient of
// their own: every item picture loads this. Pure: no React.
import { type ItemPaint, paintColour } from "@hype/contracts/item-paint";
import type { ItemStylesView } from "@hype/contracts/item-styles";
import { normalizeQuality, qualityHex } from "@hype/contracts/items";
import { parseTitleGradient } from "@hype/contracts/title-gradient-spec";

/** What the colours of a copy come from. */
export interface ColouredCopy {
	function?: string | null;
	paint?: ItemPaint | null;
	/** A pet has a tint of its own; "" for none. */
	pet?: { colour: string } | null;
	quality?: string | null;
	styles?: ItemStylesView | null;
}

const HEX = /^#?([0-9a-f]{6})$/i;
/** The colour of an item without a known rarity (Common's grey). */
const FALLBACK = "7E7E7E";

/**
 * The one colour of a copy, "RRGGBB", as the server works out a worn title's
 * (services/titles/equipped.ts): its paint's, its own, else its rarity's.
 */
export function plainColour(item: ColouredCopy): string {
	const painted = item.paint ? paintColour(item.paint) : "";
	const own = painted || HEX.exec((item.function ?? "").trim())?.[1];
	if (own) {
		return own.toUpperCase();
	}
	const quality = normalizeQuality(item.quality);
	return quality ? qualityHex(quality).replace("#", "") : FALLBACK;
}

export const isStill = (item: ColouredCopy): boolean =>
	Boolean(item.styles?.picked.includes("still"));

/**
 * The colour or gradient a copy is drawn in: a pet's tint, else its paint, else
 * its own function.
 * One plain colour where its owner picked still colours.
 */
export function drawnSpec(item: ColouredCopy): string | null | undefined {
	if (item.pet) {
		return item.pet.colour;
	}
	const spec = item.paint?.spec ?? item.function;
	return isStill(item) && parseTitleGradient(spec) ? plainColour(item) : spec;
}
