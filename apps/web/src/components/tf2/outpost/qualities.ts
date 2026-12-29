// TF2's own item colours, by quality: the colour an item's name and frame
// take in the game's backpack.

import {
	QUALITIES,
	QUALITY_COLOR,
	QUALITY_NAMES,
	type Quality,
	TF2_UNIQUE,
} from "@hype/contracts/tf2-trading";

/** The qualities to pick from, any first. */
export const QUALITY_OPTIONS = [
	{ label: "Any quality", mark: { color: null }, value: "" },
	...QUALITIES.map((id) => ({
		label: QUALITY_NAMES[id],
		mark: { color: QUALITY_COLOR[id] },
		value: id,
	})),
];

/** A picked option as a quality; "" for any. */
export function qualityOf(value: string | null): Quality | "" {
	return QUALITIES.find((known) => known === value) ?? "";
}

/** The colour of an item of this quality; the yellow of a Unique for none. */
export function qualityColor(quality: Quality | undefined): string {
	return quality ? QUALITY_COLOR[quality] : TF2_UNIQUE;
}
