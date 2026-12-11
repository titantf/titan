// What one class wears, as the stage dresses a merc: item picks (definition
// index, paint, style) and the unusual effect over his head.

import type { ClassLoadout } from "./contract";
import type { TfTeam } from "./positions";
import { COSMETIC_POSITIONS, LOADOUT_POSITIONS } from "./positions";

/** One item for the stage to put on; @hype/tf-stage dresses mercs with this type. */
export interface ItemPick {
	defindex: number;
	/** The paint colour for the merc's team, 0xRRGGBB. */
	paint?: number;
	style?: number;
}

/** The class's worn items in loadout order, painted for `team`. */
export function toItemPicks(loadout: ClassLoadout, team: TfTeam): ItemPick[] {
	return LOADOUT_POSITIONS.flatMap((position) => {
		const item = loadout[position];
		if (!item) {
			return [];
		}
		return [
			{
				defindex: item.defindex,
				...(item.paint ? { paint: item.paint[team] } : {}),
				...(item.style === undefined ? {} : { style: item.style }),
			},
		];
	});
}

/** The unusual effect of the first cosmetic that has one: what the stage shows over the head. */
export function headEffect(loadout: ClassLoadout): number | undefined {
	for (const position of COSMETIC_POSITIONS) {
		const effect = loadout[position]?.effect;
		if (effect !== undefined) {
			return effect;
		}
	}
}
