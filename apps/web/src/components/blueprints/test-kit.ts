// Helpers shared by the Blueprints tests: sample blueprints by id and
// made-up inventory rows.

import type { Picks } from "./rules";
import { SAMPLE_BLUEPRINTS } from "./sample-blueprints";
import type {
	Blueprint,
	BlueprintInput,
	CraftItemDef,
	OwnedItem,
} from "./types";

export const NOW = Date.UTC(2026, 10, 30, 12);
export const bp = (id: string): Blueprint => {
	const found = SAMPLE_BLUEPRINTS.find((b) => b.id === id);
	if (!found) {
		throw new Error(`no blueprint ${id}`);
	}
	return found;
};

/** Row `index` of a sample blueprint. */
export const row = (id: string, index = 0): BlueprintInput => {
	const input = bp(id).inputs[index];
	if (!input) {
		throw new Error(`no row ${index} in ${id}`);
	}
	return input;
};
export const pickAt = (picks: Picks, key: string): OwnedItem | undefined =>
	picks[key];

let serial = 0;
export const own = (
	item: CraftItemDef,
	flags: Partial<OwnedItem> = {}
): OwnedItem => {
	serial += 1;
	return {
		...item,
		acquiredAt: new Date(NOW - serial * 60_000).toISOString(),
		equipped: false,
		favourite: false,
		id: `t${String(serial).padStart(4, "0")}`,
		inTrade: false,
		listed: false,
		tradable: true,
		uncraftable: false,
		...flags,
	};
};
export const copies = (item: CraftItemDef, n: number) =>
	Array.from({ length: n }, () => own(item));
export const ids = (items: OwnedItem[]) => items.map((item) => item.id);
