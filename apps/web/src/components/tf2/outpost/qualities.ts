// TF2's own item colours, by quality: the colour an item's name and frame
// take in the game's backpack.

import type { ItemSpec, Quality } from "@hype/contracts/tf2-trading";
import { paintById } from "@hype/contracts/tf2-trading";

/** TF2's Unique yellow, the colour of every item that is not special. */
export const TF2_UNIQUE = "#e7b53b";

export const QUALITY_COLOR: Readonly<Record<Quality, string>> = {
	collectors: "#aa0000",
	community: "#70b04a",
	decorated: "#fafafa",
	genuine: "#4d7455",
	haunted: "#38f3ab",
	normal: "#b2b2b2",
	selfmade: "#70b04a",
	strange: "#cf6a32",
	unique: TF2_UNIQUE,
	unusual: "#8650ac",
	valve: "#a50f79",
	vintage: "#476291",
};

/** The colour of an item of this quality; the yellow of a Unique for none. */
export function qualityColor(quality: Quality | undefined): string {
	return quality ? QUALITY_COLOR[quality] : TF2_UNIQUE;
}

/** What a spec says beside its name: craft number, paint, uncraftable. */
export function specNotes(spec: ItemSpec): string[] {
	const notes: string[] = [];
	if (spec.craftable === false) {
		notes.push("Uncraftable");
	}
	if (spec.craftNumber !== undefined) {
		notes.push(`Craft #${spec.craftNumber}`);
	}
	const paint = spec.paint === undefined ? undefined : paintById(spec.paint);
	if (paint) {
		notes.push(`Painted ${paint.name}`);
	}
	return notes;
}
