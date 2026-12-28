// From a weapon item to its page in the Weapondex (#4586), which has the
// chances, tiers and robots: the item's own page links there and does not
// repeat them.
import {
	type WeaponDexCard,
	weaponPagePath,
} from "@hype/contracts/weapons/dex";

import { weaponDexCards } from "../weapondex/cards";
import { cardWeapon } from "../weapondex/weapons";

/** The page of a weapon by the `weaponKey` of its item; null without one. */
export type WeaponPageOf = (key: string | null | undefined) => string | null;

/**
 * "<source>:<TF2's number>:…" (../inventory/kept-weapon-def.ts). A robot's head
 * has a key too ("head:giant:3"), with no weapon in it.
 */
const WEAPON_KEY = /^[a-z]+:(\d+):/;

export function weaponPagesOf(
	cards: readonly Pick<WeaponDexCard, "id" | "name">[]
): WeaponPageOf {
	const pages = new Map(cards.map((card) => [card.id, weaponPagePath(card)]));
	return (key) => {
		const id = WEAPON_KEY.exec(key ?? "")?.[1];
		// A Festive or Botkiller one is on the page of the weapon it is.
		const card = id ? cardWeapon(Number(id)) : undefined;
		return card ? (pages.get(card.id) ?? null) : null;
	};
}

export const loadWeaponPages = async (): Promise<WeaponPageOf> =>
	weaponPagesOf(await weaponDexCards());
