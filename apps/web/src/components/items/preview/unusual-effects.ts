// The particle effect each unusual of the Wardrobe plays, by its id in the
// game's own list, which is also the name of its exported file
// (/assets/tf2/fx-all/fx/<id>.json). An unusual without an id here keeps its
// picture.
import type { WardrobeItem } from "@hype/contracts/wardrobe-catalog";

export const UNUSUAL_EFFECTS: Readonly<Record<string, number>> = {
	"unusual-blizzardy-storm": 30,
	"unusual-burning-flames": 13,
	"unusual-circling-heart": 19,
};

/** The game's effect of a Wardrobe piece; undefined for any other piece. */
export const unusualEffectOf = (
	item: Pick<WardrobeItem, "id" | "kind">
): number | undefined =>
	item.kind === "unusual" ? UNUSUAL_EFFECTS[item.id] : undefined;
