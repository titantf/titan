// The pictures kept weapons still miss (#1598). A definition is made on the
// first keep even when the TF2 item data has no answer just then
// (weapon-picture.ts), and older ones were made before weapons had pictures at
// all. The job `kept-weapon-pictures` (jobs/pkg-inventory.ts) calls this, so
// each gets its picture without anyone keeping that weapon again.
import { StoreItemModel } from "@hype/db";
import { KEPT_WEAPON_ITEM_TYPE } from "@hype/game-contract";

import { invalidateItemCaches } from "../../inventory/staff-items/audit";
import type { ObjectId } from "../core/types";
import { keptWeaponPicture } from "./weapon-picture";

type Picture = typeof keptWeaponPicture;

/** `<source>:<defindex>:<title>`, as keptWeaponKey (weapons.ts) writes it. */
const WEAPON_KEY_RE = /^[a-z]+:(?<defindex>\d+):/u;

/** TFClassType 1..9. */
const CLASS_TYPES = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

/** A definition without a picture. */
const NO_PICTURE = { $in: ["", null] };

/**
 * The weapon's icon. The definition does not store the class, and TF2 gives a
 * weapon one icon whichever class holds it, so the first class that has the
 * weapon answers.
 */
async function pictureOf(weaponKey: string, picture: Picture): Promise<string> {
	const defindex = Number(WEAPON_KEY_RE.exec(weaponKey)?.groups?.defindex);
	if (!Number.isInteger(defindex)) {
		return "";
	}
	const icons = await Promise.all(
		CLASS_TYPES.map((classType) => picture({ classType, defindex }))
	);
	return icons.find(Boolean) ?? "";
}

/** How many kept weapons had no picture, and how many of them got one now. */
export async function fillKeptWeaponPictures(
	picture: Picture = keptWeaponPicture
): Promise<{ filled: number; missing: number }> {
	const defs = await StoreItemModel.find(
		{
			image: NO_PICTURE,
			type: KEPT_WEAPON_ITEM_TYPE,
			weaponKey: { $type: "string" },
		},
		{ weaponKey: 1 }
	).lean<{ _id: ObjectId; weaponKey: string }[]>();
	const changed = await Promise.all(
		defs.map(async ({ _id, weaponKey }) => {
			const image = await pictureOf(weaponKey, picture);
			if (!image) {
				return 0;
			}
			const { modifiedCount } = await StoreItemModel.updateOne(
				{ _id, image: NO_PICTURE },
				{ $set: { image } }
			);
			return modifiedCount;
		})
	);
	const filled = changed.reduce((sum, n) => sum + n, 0);
	if (filled > 0) {
		invalidateItemCaches();
	}
	return { filled, missing: defs.length };
}
