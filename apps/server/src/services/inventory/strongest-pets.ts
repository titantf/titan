// "Strongest Pets First" (#3611), order 9 of the inventory list. The strength of
// a pet is worked out from its genes, its level and its species, so no index has
// it: the pets of one owner are read and sorted here, and they go before
// everything else.
import type { PetCopy } from "@hype/contracts/pets";
import { PET_ITEM_TYPE } from "@hype/contracts/pets";
import { petPower } from "@hype/contracts/pets/battle";
import { petBattleStats } from "@hype/contracts/pets/battle-stats";
import { InventoryItemModel, type mongoose } from "@hype/db";

import { oid } from "./owned-counts";
import type { OwnedDef } from "./owned-defs";

type ObjectId = mongoose.Types.ObjectId;

/** The order of INVENTORY_ORDERS (./catalog) this file is for. */
export const STRONGEST_PETS = 9;

export interface StrongestPets {
	/** Grouped: the strength of the best copy, by item. */
	best: ReadonlyMap<string, number>;
	/** Copy by copy: every pet, the strongest first. */
	ids: ObjectId[];
	/** The definitions that still have to be listed the usual way. */
	rest: OwnedDef[];
}

const newestFirst = (a: ObjectId, b: ObjectId): number =>
	String(b).localeCompare(String(a));

/** The pets among `defs` that `match` finds; nothing for any other order. */
export async function strongestPets(
	defs: OwnedDef[],
	match: Record<string, unknown>,
	order: number,
	grouped: boolean
): Promise<StrongestPets> {
	const pets = new Set(
		order === STRONGEST_PETS
			? defs.flatMap(({ item }) => (item.type === PET_ITEM_TYPE ? item.id : []))
			: []
	);
	if (pets.size === 0) {
		return { best: new Map(), ids: [], rest: defs };
	}
	const copies = await InventoryItemModel.find(
		{ ...match, itemId: { $in: [...pets].map(oid) } },
		{ itemId: 1, pet: 1 }
	).lean<{ _id: ObjectId; itemId: ObjectId; pet?: PetCopy | null }[]>();
	const strong = copies
		.map(({ _id, itemId, pet }) => ({
			_id,
			itemId: String(itemId),
			power: pet ? petPower(petBattleStats(pet)) : 0,
		}))
		.sort((a, b) => b.power - a.power || newestFirst(a._id, b._id));
	if (!grouped) {
		return {
			best: new Map(),
			ids: strong.map(({ _id }) => _id),
			rest: defs.filter(({ item }) => !pets.has(item.id)),
		};
	}
	const best = new Map<string, number>();
	for (const { itemId, power } of strong) {
		best.set(itemId, Math.max(power, best.get(itemId) ?? 0));
	}
	return { best, ids: [], rest: defs };
}
