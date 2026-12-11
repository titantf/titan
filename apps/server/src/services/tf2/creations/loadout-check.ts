// Loadout rules that need the TF2 item data: every item exists for the class
// and sits in its own slot, and an unusual effect is one TF2 has. The rules
// that need no item data (one item per slot, three cosmetics, each item once)
// are in the contract. The item data comes through the server's one TF2 file
// source (../catalog); when it cannot be read the check fails with
// 503 TF2_CATALOG_UNAVAILABLE and nothing is saved unchecked.
//
// Styles are not checked against the item data: the files list only the
// styles that change an item's model or hide part of the body, so they cannot
// say which styles exist. The contract bounds the number.

import type { Issue } from "@hype/contracts/tf2-creations/common";
import type { Loadout } from "@hype/contracts/tf2-creations/loadout";

import type { ClassItems } from "../catalog/class-items";

type LoadoutPayload = Loadout["Payload"];
type LoadoutItem = LoadoutPayload["items"][number];

async function checkItem(
	catalog: ClassItems,
	payload: LoadoutPayload,
	item: LoadoutItem,
	index: number
): Promise<Issue[]> {
	const at = (field: string) => `items.${index}.${field}`;
	const known = await catalog.item(payload.class, item.defindex);
	if (!known) {
		return [
			{
				message: `Item ${item.defindex} is not in the ${payload.class} catalog`,
				path: at("defindex"),
			},
		];
	}
	const issues: Issue[] = [];
	if (known.slot !== item.slot) {
		issues.push({
			message: `This item goes in the ${known.slot} slot`,
			path: at("slot"),
		});
	}
	if (
		item.unusual !== undefined &&
		(await catalog.effectName(item.unusual)) === undefined
	) {
		issues.push({
			message: `There is no unusual effect ${item.unusual}`,
			path: at("unusual"),
		});
	}
	return issues;
}

/** Every catalog problem in the loadout, with paths relative to the payload. */
export async function checkLoadoutAgainstCatalog(
	catalog: ClassItems,
	payload: LoadoutPayload
): Promise<Issue[]> {
	const perItem = await Promise.all(
		payload.items.map((item, index) => checkItem(catalog, payload, item, index))
	);
	return perItem.flat();
}
