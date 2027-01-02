// The Australium weapons of the TF2 builder and the loadout page: each stands in
// the backpack as an item of its own, with its gold picture and TF2's name for
// it. A pick keeps the weapon's own number and says `australium`.

import {
	ALWAYS_GOLD,
	type GoldWeapon,
	goldWeapon,
} from "@hype/contracts/tf2-items/gold";
import { sameWeapon } from "@hype/contracts/tf2-items/look";
import {
	type CatalogEntry,
	type ClassCatalog,
	catalogItem,
	type ItemPick,
} from "@hype/tf-stage";

import { festivePicture } from "./festive-picture";

const THE = /^The /;

/** The gold version a pick asks for; undefined for one TF2 never made. */
export const goldOf = ({
	australium,
	defindex,
}: ItemPick): GoldWeapon | undefined =>
	australium ? goldWeapon(defindex) : undefined;

/** What of an entry a look changes. */
type Face = Pick<CatalogEntry, "i" | "n">;

/** A weapon's entry as its Australium: "Australium Black Box", in gold. */
export function goldEntry<E extends Face>(
	defindex: number,
	entry: E
): E | undefined {
	const gold = goldWeapon(defindex);
	return (
		gold && {
			...entry,
			i: gold.picture,
			n: `Australium ${entry.n.replace(THE, "")}`,
		}
	);
}

/** An item's entry under the name and picture it is worn in: gold, with
 * festive lights, or both. */
export function wornEntry<E extends Face>(item: ItemPick, entry: E): E {
	const worn = (item.australium && goldEntry(item.defindex, entry)) || entry;
	return item.festive ? { ...worn, i: worn.i && festivePicture(worn.i) } : worn;
}

/** The entry of a picked item, as it is worn. */
export function kitEntry(
	catalog: ClassCatalog,
	item: ItemPick
): CatalogEntry | undefined {
	const entry = catalogItem(catalog, item.defindex);
	return entry && wornEntry(item, entry);
}

/** Whether two picks are the same item of the backpack: a weapon and its
 * Australium are two. */
export function sameItem(a: ItemPick, b: ItemPick): boolean {
	const gold = goldOf(a);
	return gold || goldOf(b)
		? gold?.defindex === goldOf(b)?.defindex
		: a.defindex === b.defindex;
}

/** Whether two picks are one weapon, gold or not. */
export const sameGun = (a: ItemPick, b: ItemPick): boolean =>
	sameWeapon(a.defindex).includes(b.defindex);

/** What a search finds an item by next to its name: gold ones by "gold", and
 * the three that are always gold by "Australium" too. */
export function goldWords({ australium, defindex }: ItemPick): string {
	if (ALWAYS_GOLD.includes(defindex)) {
		return " australium gold";
	}
	return australium ? " gold" : "";
}
