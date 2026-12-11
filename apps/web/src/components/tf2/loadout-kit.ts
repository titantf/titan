// What a class wears in the TF2 builder: six slots, each filled from the
// TF2 item catalog the stage reads (every TF2 item, by definition index).
// No React here, only the kit and its items.

import type {
	CatalogEntry,
	ClassCatalog,
	ItemPick,
	MercSpec,
	TfClass,
	UnusualEffectId,
} from "@hype/tf-stage";
import { catalogItem, HELD_ORDER, outfitFor } from "@hype/tf-stage";

export type WeaponSlot = (typeof HELD_ORDER)[number];

export type SlotId = WeaponSlot | "cosmetic1" | "cosmetic2" | "cosmetic3";

export const SLOTS: readonly { id: SlotId; name: string }[] = [
	{ id: "primary", name: "Primary" },
	{ id: "secondary", name: "Secondary" },
	{ id: "melee", name: "Melee" },
	{ id: "cosmetic1", name: "Cosmetic 1" },
	{ id: "cosmetic2", name: "Cosmetic 2" },
	{ id: "cosmetic3", name: "Cosmetic 3" },
];

export const SLOT_IDS: readonly SlotId[] = SLOTS.map((slot) => slot.id);

/** One picked item per slot. An empty weapon slot wears stock. */
export type Kit = Partial<Record<SlotId, ItemPick>>;

export function isWeaponSlot(slot: string): slot is WeaponSlot {
	return (HELD_ORDER as readonly string[]).includes(slot);
}

/** One item a slot can take. */
export interface PoolItem {
	defindex: number;
	entry: CatalogEntry;
}

/**
 * Everything a class can put in a slot, oldest first. TF2 lists many items
 * several times over (stock and its upgradeable twin, one medal per
 * season), so an item of the same name and model shows once.
 */
export function poolFor(catalog: ClassCatalog, slot: SlotId): PoolItem[] {
	const wanted = isWeaponSlot(slot) ? slot : "cosmetic";
	const seen = new Set<string>();
	const pool: PoolItem[] = [];
	for (const [key, entry] of Object.entries(catalog.items)) {
		if (entry.s !== wanted || !(entry.m && entry.i)) {
			continue;
		}
		const twin = `${entry.n}|${entry.m}`;
		if (!seen.has(twin)) {
			seen.add(twin);
			pool.push({ defindex: Number(key), entry });
		}
	}
	return pool.sort((a, b) => a.defindex - b.defindex);
}

/** The items whose name holds every word of the search. */
export function searchPool(
	pool: readonly PoolItem[],
	search: string
): readonly PoolItem[] {
	const words = search.toLowerCase().split(" ").filter(Boolean);
	if (words.length === 0) {
		return pool;
	}
	return pool.filter(({ entry }) => {
		const name = entry.n.toLowerCase();
		return words.every((word) => name.includes(word));
	});
}

/** The hat each class walks in wearing, by definition index. */
const STARTER_HATS: Readonly<Record<TfClass, number>> = {
	demoman: 332,
	engineer: 94,
	heavy: 97,
	medic: 101,
	pyro: 435,
	scout: 126,
	sniper: 344,
	soldier: 378,
	spy: 55,
};

/** What a class walks in with: stock weapons and its own hat. */
export function starterKit(catalog: ClassCatalog, cls: TfClass): Kit {
	const kit: Kit = {};
	for (const slot of HELD_ORDER) {
		const defindex = catalog.stock[slot];
		if (defindex !== undefined) {
			kit[slot] = { defindex };
		}
	}
	if (catalogItem(catalog, STARTER_HATS[cls])) {
		kit.cosmetic1 = { defindex: STARTER_HATS[cls] };
	}
	return kit;
}

/** What a slot shows: its pick, or stock in a weapon slot left empty. */
export function slotPick(
	catalog: ClassCatalog | null,
	kit: Kit,
	slot: SlotId
): ItemPick | undefined {
	const stock = catalog && isWeaponSlot(slot) ? catalog.stock[slot] : undefined;
	return kit[slot] ?? (stock === undefined ? undefined : { defindex: stock });
}

/** The picks of a kit, for the stage's outfitFor. */
export function kitPicks(kit: Kit): ItemPick[] {
	return SLOT_IDS.flatMap((slot) => kit[slot] ?? []);
}

/** The merc the stage draws for a kit: what it wears, and the weapon in its
 * hands. A class with no kit yet wears what it walked in with. */
export function mercSpec(
	catalog: ClassCatalog | null,
	cls: TfClass,
	kit: Kit | null,
	held: WeaponSlot,
	effect: UnusualEffectId | ""
): MercSpec {
	const unusual = effect || undefined;
	if (!catalog) {
		return { cls, pose: held, unusual };
	}
	const picks = kitPicks(kit ?? starterKit(catalog, cls));
	const outfit = outfitFor(catalog, picks, held);
	return { cls, items: outfit.items, pose: outfit.held ?? held, unusual };
}
