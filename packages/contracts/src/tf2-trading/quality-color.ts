// TF2's own item colours, on their own: a page that only draws the colour of
// a quality does not load the schemas of the item specs (#2008).

import type { Quality } from "./item-spec";

/** TF2's Unique yellow, the colour of every item that is not special. */
export const TF2_UNIQUE = "#ffd700";

/** TF2's own item colours, by quality. */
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
