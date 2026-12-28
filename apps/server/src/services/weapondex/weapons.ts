// TF2's weapons as the Weapondex (#4586) counts them: a Festive or Botkiller
// one is the weapon it is a look of, so every card is one weapon.
import {
	type NamedWeapon,
	weaponsOfRows,
} from "@hype/contracts/mvm/robot-weapon-rows";

import file from "./tf2-weapons.json";

const WEAPONS = weaponsOfRows(file.weapons);

/** The weapon of a card, by the number of any of its looks. */
export function cardWeapon(id: number): NamedWeapon | undefined {
	const weapon = WEAPONS.get(id);
	return weapon?.lookOf === undefined ? weapon : WEAPONS.get(weapon.lookOf);
}

/** Every number of a card's weapon: its own and those of its looks. */
export const looksOf = (card: number): number[] =>
	[...WEAPONS.keys()].filter((id) => cardWeapon(id)?.id === card);

/** Every weapon that can have a card. */
export const CARD_WEAPONS: readonly NamedWeapon[] = [
	...WEAPONS.values(),
].filter(({ lookOf }) => lookOf === undefined);
