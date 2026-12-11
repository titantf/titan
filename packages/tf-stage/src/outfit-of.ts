// The signed-in player's own look for one class, from what that class has
// equipped in TF2: its cosmetics (hats and miscs, with their paint for the
// team and their style) and the unusual effect of the first one that has an
// effect. No loadout, or one with no cosmetics, gives the stock look (null).

import type { ClassLoadout, ItemPick, TfTeam } from "@hype/tf-equipped";
import { COSMETIC_POSITIONS, headEffect, toItemPicks } from "@hype/tf-equipped";

export interface OwnOutfit {
	/** The class's equipped cosmetics, painted for the team. */
	cosmetics: ItemPick[];
	/** The unusual effect id of the first cosmetic that has one. */
	effect?: number;
}

/** Only the cosmetic positions of a class's loadout: the climber keeps his
 * stock weapons. */
function cosmeticsOf(loadout: ClassLoadout): ClassLoadout {
	const kept: ClassLoadout = {};
	for (const position of COSMETIC_POSITIONS) {
		const item = loadout[position];
		if (item) {
			kept[position] = item;
		}
	}
	return kept;
}

/** The look a class's equipped loadout gives on a team, or null for the
 * stock look. */
export function ownOutfitOf(
	loadout: ClassLoadout | null | undefined,
	team: TfTeam
): OwnOutfit | null {
	if (!loadout) {
		return null;
	}
	const worn = cosmeticsOf(loadout);
	const cosmetics = toItemPicks(worn, team);
	if (cosmetics.length === 0) {
		return null;
	}
	const effect = headEffect(worn);
	return effect === undefined ? { cosmetics } : { cosmetics, effect };
}
