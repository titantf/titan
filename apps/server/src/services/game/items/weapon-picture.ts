// The picture of a kept weapon (#1348): TF2's own backpack icon of the weapon,
// from the TF2 item data (tf2/catalog/class-items.ts). Empty when the class
// does not know the weapon or the data cannot be read just now; the next keep
// of the same weapon asks again (weapons.ts). Never throws.
import type { TfClass } from "@hype/contracts/tf2-creations/common";
import type { KeptWeapon } from "@hype/game-contract";

import {
	type ClassItems,
	createClassItems,
} from "../../tf2/catalog/class-items";
import { tf2JsonSource } from "../../tf2/catalog/source";
import { iconUrl } from "../../tf2/trading/catalog/look-files";

/** By TFClassType 1..9, the order the game numbers its classes in. */
const TF_CLASS_BY_TYPE: readonly (TfClass | undefined)[] = [
	undefined,
	"scout",
	"sniper",
	"soldier",
	"demoman",
	"medic",
	"heavy",
	"pyro",
	"spy",
	"engineer",
];

let shared: ClassItems | null = null;

function classItems(): ClassItems | null {
	const source = tf2JsonSource();
	if (!source.configured) {
		return null;
	}
	shared ??= createClassItems(source);
	return shared;
}

export async function keptWeaponPicture(
	weapon: Pick<KeptWeapon, "classType" | "defindex">,
	items: ClassItems | null = classItems()
): Promise<string> {
	const tfClass = TF_CLASS_BY_TYPE[weapon.classType];
	if (!(items && tfClass)) {
		return "";
	}
	try {
		const item = await items.item(tfClass, weapon.defindex);
		return iconUrl(item?.icon ?? null);
	} catch {
		// The item data cannot be read now: keeping the weapon matters more.
		return "";
	}
}
