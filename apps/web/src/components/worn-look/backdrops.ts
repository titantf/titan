// Avatar backdrops: the ground behind a player's worn look, wherever that
// look stands in for their avatar (lists, chat, the profile, the "Worn in
// game" card). A backdrop is an item a player owns and wears, like the other
// Flair kinds. This list is shaped like Flair's catalogue (kind "backdrop",
// ids "backdrop-<name>", art class "flair-backdrop--<name>") so it can
// replace the backdrop entries there as it is.
//
// The art is CSS only (backdrops.css, one rule per id). The worn look itself
// is one see-through picture, so changing the backdrop never draws the look
// again and never asks Steam for anything.
import type { ItemQuality } from "@hype/contracts/items";

export interface Backdrop {
	/** True when the art moves (on hover in lists, always on the profile). */
	animated: boolean;
	blurb: string;
	id: string;
	name: string;
	quality: ItemQuality;
}

/** Price of one backdrop, in hours of play (Flair's ladder). */
export const BACKDROP_HOURS = 6;

const PREFIX = "backdrop-";

const item = (
	slug: string,
	name: string,
	blurb: string,
	{
		animated = false,
		quality = "Common",
	}: { animated?: boolean; quality?: ItemQuality } = {}
): Backdrop => ({ animated, blurb, id: PREFIX + slug, name, quality });

export const BACKDROPS: readonly Backdrop[] = [
	item("crate", "Supply crate", "Warm planks from the Mann Co. warehouse."),
	item("bullseye", "Target practice", "Red and cream rings. Aim for the head."),
	item("hazard", "Hazard tape", "Yellow and black. Keep clear of the cart."),
	item("comic", "Comic print", "Printed dots on warm paper."),
	item("checker", "Finish line", "The flag at the end of the track."),
	item("camo", "Jungle camo", "Good for hiding. Less good in a red shirt.", {
		quality: "Uncommon",
	}),
	item(
		"blueprint",
		"Blueprint",
		"Drawn up by an Engineer at 3 in the morning.",
		{
			quality: "Uncommon",
		}
	),
	item("badlands", "Badlands dusk", "Mesas, a low sun and a long day done.", {
		quality: "Uncommon",
	}),
	item("sunburst", "Sunburst", "Poster rays that turn slowly.", {
		animated: true,
		quality: "Rare",
	}),
	item("coldfront", "Coldfront", "Pines on the ridge and snow coming down.", {
		animated: true,
		quality: "Rare",
	}),
	item("night", "Night watch", "A full moon and stars that blink.", {
		animated: true,
		quality: "Rare",
	}),
	item("stage", "Stage lights", "Velvet curtain, two beams, all eyes on you.", {
		animated: true,
		quality: "Epic",
	}),
	item("spectrum", "Spectrum", "The 2026 colours, drifting past.", {
		animated: true,
		quality: "Epic",
	}),
	item("australium", "Australium", "Solid gold with a slow shine.", {
		animated: true,
		quality: "Legendary",
	}),
];

const BY_ID = new Map(BACKDROPS.map((backdrop) => [backdrop.id, backdrop]));

/** The backdrop with this id; null for none, which is the team wall. */
export const backdropById = (id: string | null | undefined): Backdrop | null =>
	BY_ID.get(id ?? "") ?? null;

/** "backdrop-night" to "night": the name its art class ends in. */
export const backdropSlug = (id: string): string =>
	id.startsWith(PREFIX) ? id.slice(PREFIX.length) : id;
