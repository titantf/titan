// The TF2 item catalog per class (Renown's tools/tf-items.ts writes it) and
// the step from picked items, by definition index, to what the stage puts
// on. Optional: the stage itself only needs model paths.

import type { ItemPick } from "@hype/tf-equipped";

import { catalogUrl, fetchJsonOnce } from "./assets";
import { HELD_ORDER } from "./classes";
import type { StageItem } from "./dress";

/** One catalog entry, as Renown's tools/tf-items.ts writes it. */
export interface CatalogEntry {
	/** The stand pose TF2 holds the weapon in (items_game's anim_slot), when
	 * it is not its slot (`s`). The Demoman's Grenade Launcher stands in
	 * "secondary", Bonk! in "item1". */
	a?: string;
	/** Body groups this item sets on the class model: { hat: 1 }. */
	b?: Record<string, number>;
	/** Backpack icon, under materials/ and without .vtf. */
	i?: string;
	/** Model, under models/ and without .mdl. */
	m?: string;
	/** Name, as TF2 shows it. */
	n: string;
	/** primary, secondary, melee, pda, pda2, building, or cosmetic. */
	s: string;
	/** Styles that change the model or hide more. */
	st?: Record<string, { m?: string; b?: Record<string, number> }>;
	/** A weapon worn rather than held: boots, shields, backpacks. */
	w?: 1;
	/** A second model that comes with it (a sheath, a quiver, a banner's
	 * backpack): items_game's extra_wearable. */
	x?: string;
}

export interface ClassCatalog {
	class: string;
	items: Record<string, CatalogEntry>;
	/** Stock weapon definition index per slot. */
	stock: Partial<Record<string, number>>;
	v: number;
}

export function fetchCatalog(base: string, cls: string): Promise<ClassCatalog> {
	return fetchJsonOnce<ClassCatalog>(catalogUrl(base, cls));
}

/** The catalog entry of a definition index. */
export function catalogItem(
	catalog: ClassCatalog,
	defindex: number
): CatalogEntry | undefined {
	return catalog.items[String(defindex)];
}

/** The entry with its style laid over. */
export function entryFor(
	catalog: ClassCatalog,
	pick: ItemPick
): CatalogEntry | undefined {
	const entry = catalogItem(catalog, pick.defindex);
	if (!entry) {
		return;
	}
	const style = pick.style === undefined ? undefined : entry.st?.[pick.style];
	if (!style) {
		return entry;
	}
	return { ...entry, b: { ...entry.b, ...style.b }, m: style.m ?? entry.m };
}

/** The body groups an entry sets (choices above 0). */
function setGroups(entry: CatalogEntry): Record<string, number> {
	return Object.fromEntries(
		Object.entries(entry.b ?? {}).filter(([, value]) => value > 0)
	);
}

/** The stage items of one entry. `held` marks its own model as the weapon
 * in the merc's hands; a second model (a sheath, a quiver) is worn, once:
 * a wearable whose extra_wearable is its own model (the Razorback) is one
 * model on the body. */
export function toItems(
	entry: CatalogEntry,
	paint?: number,
	held = false
): StageItem[] {
	const bodygroups = setGroups(entry);
	const out: StageItem[] = [];
	if (entry.m) {
		out.push({ bodygroups, model: entry.m, paint, ...(held && { held }) });
	}
	if (entry.x && entry.x !== entry.m) {
		out.push({ bodygroups, model: entry.x, paint });
	}
	if (out.length === 0) {
		// No model of its own, but it may still change the body.
		out.push({ bodygroups, model: "" });
	}
	return out;
}

/** Body groups a weapon left in the pack still sets: TF2 draws the
 * Gunslinger as the Engineer's right arm whatever he holds. Every other
 * group a weapon sets (boxing gloves hide the hands) shows only while it is
 * in his hands. */
const PACKED_GROUPS: readonly string[] = ["rightarm"];

/** What a weapon left in the pack still puts on: its PACKED_GROUPS, as one
 * item with no model, and its second model (extra_wearable), which TF2 puts
 * on with the weapon whatever he holds: a banner's backpack, the Quick-Fix's
 * pack with the body groups the weapon sets. The stage leaves that model
 * off when it rides the gun's bones (StageItem.packed: a Botkiller's head
 * goes away with the gun). */
export function packedItems(entry: CatalogEntry, paint?: number): StageItem[] {
	const out: StageItem[] = [];
	if (entry.x && entry.x !== entry.m) {
		out.push({
			bodygroups: setGroups(entry),
			model: entry.x,
			packed: true,
			paint,
		});
	}
	const bodygroups = Object.fromEntries(
		Object.entries(setGroups(entry)).filter(([group]) =>
			PACKED_GROUPS.includes(group)
		)
	);
	if (Object.keys(bodygroups).length > 0) {
		out.push({ bodygroups, model: "" });
	}
	return out;
}

/** Whether an item puts anything on or changes the body. */
function changesMerc(item: StageItem): boolean {
	return Boolean(item.model) || Object.keys(item.bodygroups ?? {}).length > 0;
}

export interface Outfit {
	/** The slot of the weapon in the merc's hands. */
	held?: string;
	items: StageItem[];
	/** The stand pose of the weapon in his hands: its anim slot, else its
	 * slot. */
	pose?: string;
}

/** One slot's weapon, and only it, in the merc's hands (what a clip plays
 * with: clip-weapons.ts). */
export interface StrictHold {
	/** Weapons this slot's animation never shows. */
	avoid?: readonly number[];
	/** The only weapons it shows: his own if it is one, else the first the
	 * catalog has. */
	only?: readonly number[];
	slot: string;
}

/** A weapon that fits a strict hold: held rather than worn, and allowed. */
function fits(
	catalog: ClassCatalog,
	hold: StrictHold,
	defindex: number
): boolean {
	const entry = catalogItem(catalog, defindex);
	if (!entry || entry.w) {
		return false;
	}
	return hold.only
		? hold.only.includes(defindex)
		: !hold.avoid?.includes(defindex);
}

/** The held items of a strict hold: his pick for the slot if it fits, else
 * the slot's stock or the first allowed weapon. Empty if none fits. */
function strictItems(
	catalog: ClassCatalog,
	picks: readonly ItemPick[],
	hold: StrictHold
): StageItem[] {
	const pick = picks.find(
		(candidate) =>
			catalogItem(catalog, candidate.defindex)?.s === hold.slot &&
			fits(catalog, hold, candidate.defindex)
	);
	if (pick) {
		const entry = entryFor(catalog, pick);
		return entry ? toItems(entry, pick.paint, true) : [];
	}
	const fallback = hold.only
		? hold.only.find((defindex) => fits(catalog, hold, defindex))
		: catalog.stock[hold.slot];
	const entry =
		fallback === undefined ? undefined : catalogItem(catalog, fallback);
	return entry ? toItems(entry, undefined, true) : [];
}

/** A slot's weapon: his pick for it, else the slot's stock. */
function slotWeapon(
	catalog: ClassCatalog,
	picks: readonly ItemPick[],
	slot: string
): { entry?: CatalogEntry; pick?: ItemPick } {
	const pick = picks.find(
		(candidate) => catalogItem(catalog, candidate.defindex)?.s === slot
	);
	if (pick) {
		return { entry: entryFor(catalog, pick), pick };
	}
	const stock = catalog.stock[slot];
	return {
		entry: stock === undefined ? undefined : catalogItem(catalog, stock),
	};
}

/** Where a held weapon goes: in his hands while they are free, else in the
 * pack; "none" for the weapon a strict hold already put in his hands. */
type WeaponPlace = "hands" | "none" | "pack";

function weaponPlace(
	slot: string,
	held: string | undefined,
	strict: StrictHold | undefined
): WeaponPlace {
	if (!(held || strict)) {
		return "hands";
	}
	return strict && slot === held ? "none" : "pack";
}

/** What one weapon slot puts on: a worn weapon (boots, shields) always goes
 * on; a held one as `place` says. */
function weaponItems(
	entry: CatalogEntry,
	paint: number | undefined,
	place: WeaponPlace
): StageItem[] {
	if (entry.w) {
		return toItems(entry, paint);
	}
	if (place === "hands") {
		return toItems(entry, paint, true);
	}
	return place === "pack" ? packedItems(entry, paint) : [];
}

/**
 * What a class wears for a set of picks. The merc holds one weapon, as in
 * TF2's loadout preview: the primary, or the first weapon that is held
 * rather than worn, in the stand pose of its anim slot. Worn weapons
 * (boots, shields) and every cosmetic go on too, and a weapon left in the
 * pack puts on only its PACKED_GROUPS and its second model (packedItems).
 * Empty weapon slots fall back to stock. A slot name for `hold` puts that
 * slot's weapon in the merc's hands instead, if it is a held one; a
 * StrictHold puts exactly that weapon there, or none.
 */
export function outfitFor(
	catalog: ClassCatalog,
	picks: readonly ItemPick[],
	hold?: string | StrictHold
): Outfit {
	const items: StageItem[] = [];
	const strict = typeof hold === "object" ? hold : undefined;
	if (strict) {
		items.push(...strictItems(catalog, picks, strict));
	}
	let held = strict && items.length > 0 ? strict.slot : undefined;
	// A clip's strict hold plays in its own slot's pose.
	let pose = held;
	const order =
		typeof hold === "string"
			? [hold, ...HELD_ORDER.filter((slot) => slot !== hold)]
			: HELD_ORDER;
	for (const slot of order) {
		const { entry, pick } = slotWeapon(catalog, picks, slot);
		if (!entry) {
			continue;
		}
		const place = weaponPlace(slot, held, strict);
		items.push(...weaponItems(entry, pick?.paint, place));
		if (place === "hands" && !entry.w) {
			held = slot;
			pose = entry.a ?? slot;
		}
	}
	for (const pick of picks) {
		const entry = entryFor(catalog, pick);
		if (entry?.s === "cosmetic") {
			items.push(...toItems(entry, pick.paint));
		}
	}
	return { held, items: items.filter(changesMerc), pose };
}
