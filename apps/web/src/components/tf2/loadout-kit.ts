// What a class wears in the TF2 builder: three weapons, three cosmetics and
// a taunt, each filled from the TF2 item catalog the stage reads (every TF2
// item, by definition index) and the list of taunts. No React here, only the
// kit and its items.

import type { LookItemKind } from "@hype/contracts/tf2-items/look";
import type {
	ItemLook,
	TauntsFile,
	Wear,
} from "@hype/contracts/tf2-items/skin";
import {
	type CatalogEntry,
	type ClassCatalog,
	catalogItem,
	HELD_ORDER,
	type ItemPick,
	type MercSpec,
	outfitFor,
	type TeamId,
	type TfClass,
	UNUSUAL_BY_TF_ID,
	type UnusualEffectId,
	unusualId,
} from "@hype/tf-stage";

export type WeaponSlot = (typeof HELD_ORDER)[number];

type CosmeticSlot = "cosmetic1" | "cosmetic2" | "cosmetic3";

export type SlotId = WeaponSlot | CosmeticSlot | "taunt";

export const SLOTS: readonly { id: SlotId; name: string }[] = [
	{ id: "primary", name: "Primary" },
	{ id: "secondary", name: "Secondary" },
	{ id: "melee", name: "Melee" },
	{ id: "cosmetic1", name: "Cosmetic 1" },
	{ id: "cosmetic2", name: "Cosmetic 2" },
	{ id: "cosmetic3", name: "Cosmetic 3" },
	{ id: "taunt", name: "Taunt" },
];

export const COSMETIC_SLOTS: readonly CosmeticSlot[] = [
	"cosmetic1",
	"cosmetic2",
	"cosmetic3",
];

export const SLOT_IDS: readonly SlotId[] = SLOTS.map((slot) => slot.id);

/** A picked item: what the stage puts on, and the skin, wear, unusual effect
 * (TF2's id), killstreak (1 to 3) and sheen (TF2's id) it has. */
export interface KitItem extends ItemPick {
	killstreak?: number;
	sheen?: number;
	skin?: number;
	unusual?: number;
	wear?: Wear;
}

/** One picked item per slot. An empty weapon slot wears stock. */
export type Kit = Partial<Record<SlotId, KitItem>>;

export function isWeaponSlot(slot: string): slot is WeaponSlot {
	return (HELD_ORDER as readonly string[]).includes(slot);
}

export function isCosmeticSlot(slot: SlotId): slot is CosmeticSlot {
	return (COSMETIC_SLOTS as readonly SlotId[]).includes(slot);
}

/** The kind of item a slot holds, for the skin, wear and effect control. */
export function slotKind(slot: SlotId): LookItemKind {
	if (slot === "taunt") {
		return slot;
	}
	return isWeaponSlot(slot) ? "weapon" : "cosmetic";
}

/** The skin, wear and effect of a picked item. */
export function lookOf({ skin, unusual, wear }: KitItem): ItemLook {
	return {
		...(unusual === undefined ? {} : { effect: unusual }),
		...(skin === undefined ? {} : { skin }),
		...(wear === undefined ? {} : { wear }),
	};
}

/** The item with another skin, wear and effect. */
export function withLook(item: KitItem, look: ItemLook): KitItem {
	const { skin: _skin, unusual: _unusual, wear: _wear, ...bare } = item;
	return {
		...bare,
		...(look.skin === undefined ? {} : { skin: look.skin }),
		...(look.effect === undefined ? {} : { unusual: look.effect }),
		...(look.wear === undefined ? {} : { wear: look.wear }),
	};
}

/** The item that takes a slot from `before`: a cosmetic keeps the paint and
 * effect of the one it replaces. */
export function nextItem(
	slot: SlotId,
	defindex: number,
	before: KitItem | undefined
): KitItem {
	if (before?.defindex === defindex) {
		return before;
	}
	if (slotKind(slot) !== "cosmetic") {
		return { defindex };
	}
	return {
		defindex,
		...(before?.paint === undefined ? {} : { paint: before.paint }),
		...(before?.unusual === undefined ? {} : { unusual: before.unusual }),
	};
}

/** The class's catalog with its taunts, as items of the taunt slot. */
export function withTaunts(
	catalog: ClassCatalog,
	{ items }: TauntsFile,
	cls: TfClass
): ClassCatalog {
	const taunts = Object.entries(items)
		.filter(([, taunt]) => taunt.classes.includes(cls))
		.map(([defindex, { name, picture }]): [string, CatalogEntry] => [
			defindex,
			{ n: name, s: "taunt", ...(picture ? { i: picture } : {}) },
		]);
	return {
		...catalog,
		items: { ...catalog.items, ...Object.fromEntries(taunts) },
	};
}

/** Whether the builder offers an item: a hat or weapon that has a picture
 * and a model, a newer one whose model is not made yet, and every taunt. */
function offered(entry: CatalogEntry): boolean {
	return Boolean(entry.s === "taunt" || entry.nm || (entry.m && entry.i));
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
	const kind = slotKind(slot);
	const wanted = kind === "weapon" ? slot : kind;
	const seen = new Set<string>();
	const pool: PoolItem[] = [];
	for (const [key, entry] of Object.entries(catalog.items)) {
		if (entry.s !== wanted || !offered(entry)) {
			continue;
		}
		const twin = `${entry.n}|${entry.m ?? ""}`;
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
): KitItem | undefined {
	const stock = catalog && isWeaponSlot(slot) ? catalog.stock[slot] : undefined;
	return kit[slot] ?? (stock === undefined ? undefined : { defindex: stock });
}

/** The picks of a kit, for the stage's outfitFor: all but the taunt, which
 * is not something he wears. */
export function kitPicks(kit: Kit): KitItem[] {
	return SLOT_IDS.flatMap((slot) =>
		slot === "taunt" ? [] : (kit[slot] ?? [])
	);
}

/** TF2's id of an effect the stage draws. */
function tfEffectId(effect: UnusualEffectId): number | undefined {
	const id = Object.keys(UNUSUAL_BY_TF_ID).find(
		(key) => UNUSUAL_BY_TF_ID[Number(key)] === effect
	);
	return id === undefined ? undefined : Number(id);
}

const hatEffects = (kit: Kit): number[] =>
	COSMETIC_SLOTS.flatMap((slot) => kit[slot]?.unusual ?? []);

/**
 * The kit of an older link, whose one effect stands beside the items: it
 * goes on the first cosmetic, as TF2 keeps it on the hat. Unchanged when a
 * cosmetic has an effect of its own or there is none to put it on.
 */
export function crownedKit(kit: Kit, effect: UnusualEffectId | ""): Kit {
	const slot = COSMETIC_SLOTS.find((id) => kit[id]);
	const hat = slot && kit[slot];
	const unusual = effect ? tfEffectId(effect) : undefined;
	if (!(hat && unusual) || hatEffects(kit).length > 0) {
		return kit;
	}
	return { ...kit, [slot]: { ...hat, unusual } };
}

/** The slot whose effect the stage draws: the first cosmetic with one it can. */
function drawnEffectSlot(kit: Kit): CosmeticSlot | undefined {
	return COSMETIC_SLOTS.find((slot) => unusualId(kit[slot]?.unusual));
}

/**
 * What of a kit the 3D merc does not show yet, by name: weapon skins,
 * effects and sheens, hat effects the stage has no drawing of (and any after the first),
 * the taunt, and items newer than the converted models.
 */
export function notDrawn(catalog: ClassCatalog, kit: Kit): string[] {
	const crowned = drawnEffectSlot(kit);
	return SLOT_IDS.flatMap((slot) => {
		const item = kit[slot];
		const entry = item && catalogItem(catalog, item.defindex);
		if (!entry) {
			return [];
		}
		if (slot === "taunt" || entry.nm) {
			return [entry.n];
		}
		const parts = [
			...(item.skin === undefined ? [] : ["skin"]),
			...(item.unusual === undefined || slot === crowned ? [] : ["effect"]),
			...(item.sheen === undefined ? [] : ["sheen"]),
		];
		return parts.length > 0 ? [`${entry.n} (${parts.join(", ")})`] : [];
	});
}

/** The merc the stage draws for a kit: what it wears, the weapon in its
 * hands and his team, whose skin he and his items wear (the stage puts a
 * team paint's BLU side on a BLU merc). A class with no kit yet wears what
 * it walked in with. */
export function mercSpec(
	catalog: ClassCatalog | null,
	cls: TfClass,
	kit: Kit | null,
	held: WeaponSlot,
	effect: UnusualEffectId | "",
	team: TeamId = "red"
): MercSpec {
	const effectSlot = kit ? drawnEffectSlot(kit) : undefined;
	const own = effectSlot && unusualId(kit?.[effectSlot]?.unusual);
	const worn = kit !== null && hatEffects(kit).length > 0;
	const unusual = worn ? own : effect || undefined;
	// RED is the stage's own look, left out as the stage leaves it.
	const skin = team === "blu" ? { team } : {};
	if (!catalog) {
		return { cls, pose: held, unusual, ...skin };
	}
	const picks = kitPicks(kit ?? starterKit(catalog, cls));
	const outfit = outfitFor(catalog, picks, held);
	return {
		cls,
		items: outfit.items,
		pose: outfit.pose ?? held,
		unusual,
		...skin,
	};
}
