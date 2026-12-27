// What a class wears in the TF2 builder: three weapons, a Spy's watch, three
// cosmetics and eight taunts, each filled from the TF2 item catalog the stage
// reads (every TF2 item, by definition index), the list of TF2's taunts and
// Titan's own ones. No React here, only the kit and its items.

import {
	type Killstreak,
	killstreakFor,
	type LoadoutSlot,
} from "@hype/contracts/tf2-creations/loadout-item";
import type { RandomSlotName } from "@hype/contracts/tf2-creations/random";
import {
	LOADOUT_SPELLS,
	type SpellId,
	spellById,
} from "@hype/contracts/tf2-creations/spells";
import type { LookItemKind } from "@hype/contracts/tf2-items/look";
import type { ItemLook, Wear } from "@hype/contracts/tf2-items/skin";
import type { Quality } from "@hype/contracts/tf2-trading/item-spec";
import { effectGroupOf } from "@hype/contracts/wardrobe-tf2";
import {
	type CatalogEntry,
	type ClassCatalog,
	catalogItem,
	HELD_ORDER,
	hasPaint,
	type ItemPick,
	type MercSpec,
	outfitFor,
	type TeamId,
	type TfClass,
	UNUSUAL_BY_TF_ID,
	type UnusualEffectId,
} from "@hype/tf-stage";

import { kitEntry, sameGun, sameItem } from "./gold-items";
import { hasPropModel, propItem } from "./taunt-prop-item";
import {
	isTauntSlot,
	TAUNT_SLOTS,
	type TauntSlot,
	tauntPlace,
} from "./taunt-slots";

export type WeaponSlot = (typeof HELD_ORDER)[number];

type CosmeticSlot = "cosmetic1" | "cosmetic2" | "cosmetic3";

/** `pda2` is the Spy's watch, by TF2's own name for its slot. */
export type SlotId = WeaponSlot | CosmeticSlot | "pda2" | TauntSlot;

export const SLOTS: readonly { id: SlotId; name: string }[] = [
	{ id: "primary", name: "Primary" },
	{ id: "secondary", name: "Secondary" },
	{ id: "melee", name: "Melee" },
	{ id: "pda2", name: "Watch" },
	{ id: "cosmetic1", name: "Cosmetic 1" },
	{ id: "cosmetic2", name: "Cosmetic 2" },
	{ id: "cosmetic3", name: "Cosmetic 3" },
	...TAUNT_SLOTS.map((id) => ({ id, name: `Taunt ${tauntPlace(id)}` })),
];

/** The weapon slot a class has nothing for in TF2: a Spy's revolver is his
 * secondary, and he has no primary. */
const NO_WEAPON: Partial<Record<TfClass, WeaponSlot>> = { spy: "primary" };

/** The slots a class has, in order; one it has nothing for stays only while
 * an old link or save put something in it. */
export function slotsFor(cls: TfClass, kit: Kit, taunts: boolean) {
	const has = (id: SlotId): boolean => {
		if (isTauntSlot(id)) {
			return taunts;
		}
		return id === "pda2" ? cls === "spy" : id !== NO_WEAPON[cls];
	};
	return SLOTS.filter(({ id }) => kit[id] !== undefined || has(id));
}

/** The slot of `slots` that is open or in hand: the one asked for, else the
 * first there is. */
export function slotAt(
	slots: readonly { id: SlotId }[],
	wanted: SlotId
): SlotId {
	return slots.some(({ id }) => id === wanted)
		? wanted
		: (slots[0]?.id ?? wanted);
}

export const COSMETIC_SLOTS: readonly CosmeticSlot[] = [
	"cosmetic1",
	"cosmetic2",
	"cosmetic3",
];

export const SLOT_IDS: readonly SlotId[] = SLOTS.map((slot) => slot.id);

/** A picked item: what the stage puts on, and the skin, wear, unusual effect
 * (TF2's id), killstreak (1 to 3), sheen, killstreaker (TF2's ids) and
 * Halloween spells it has. A weapon can be Festive too. No `quality` is none
 * picked: a Unique, or an Unusual with an effect (item-quality.ts). */
export interface KitItem extends ItemPick {
	killstreak?: number;
	killstreaker?: number;
	/** The Strange Parts of a Strange weapon (strange-pick.ts). */
	parts?: number[];
	quality?: Quality;
	sheen?: number;
	skin?: number;
	spells?: SpellId[];
	unusual?: number;
	wear?: Wear;
}

/** One picked item per slot. In game an empty slot keeps the player's own
 * item; the merc on the site holds stock there. */
export type Kit = Partial<Record<SlotId, KitItem>>;

export function isWeaponSlot(slot: string): slot is WeaponSlot {
	return (HELD_ORDER as readonly string[]).includes(slot);
}

export function isCosmeticSlot(slot: SlotId): slot is CosmeticSlot {
	return (COSMETIC_SLOTS as readonly SlotId[]).includes(slot);
}

/** The kind of item a slot holds, for the skin, wear and effect control. */
export function slotKind(
	slot: LoadoutSlot | SlotId
): Exclude<LookItemKind, "warpaint"> {
	if (isTauntSlot(slot)) {
		return "taunt";
	}
	return slot.startsWith("cosmetic") ? "cosmetic" : "weapon";
}

/** The slot as saved loadouts and the item rules name it. */
export function savedSlot(slot: SlotId): RandomSlotName {
	if (isTauntSlot(slot)) {
		return "taunt";
	}
	return isCosmeticSlot(slot) ? "cosmetic" : slot;
}

/** The skin, wear and effect of a picked item. */
export function lookOf({ skin, unusual, wear }: KitItem): ItemLook {
	return {
		...(unusual === undefined ? {} : { effect: unusual }),
		...(skin === undefined ? {} : { skin }),
		...(wear === undefined ? {} : { wear }),
	};
}

/** The item with another skin, wear and effect; a skin covers the gold. */
export function withLook(item: KitItem, look: ItemLook): KitItem {
	const {
		australium,
		skin: _skin,
		unusual: _unusual,
		wear: _wear,
		...bare
	} = item;
	return {
		...bare,
		...(australium && look.skin === undefined ? { australium } : {}),
		...(look.skin === undefined ? {} : { skin: look.skin }),
		...(look.effect === undefined ? {} : { unusual: look.effect }),
		...(look.wear === undefined ? {} : { wear: look.wear }),
	};
}

/** The weapon in Australium gold, which takes the place of its skin, or not. */
export function withGold(item: KitItem, on: boolean): KitItem {
	const { australium: _gold, ...plain } = item;
	if (!on) {
		return plain;
	}
	const { skin: _skin, wear: _wear, ...bare } = plain;
	return { ...bare, australium: true };
}

/** The item with another killstreak, as far as its slot and tier have it. */
export function withKillstreak(
	slot: SlotId,
	item: KitItem,
	next: Killstreak
): KitItem {
	const {
		killstreak: _tier,
		killstreaker: _eyes,
		sheen: _sheen,
		...bare
	} = item;
	return { ...bare, ...killstreakFor(savedSlot(slot), next) };
}

/** The item with this spell in place of its spell of the same kind (the TF2
 * attribute it sets); without one when `id` is undefined. */
export function withSpell(
	item: KitItem,
	attribute: number,
	id: SpellId | undefined
): KitItem {
	const { spells = [], ...bare } = item;
	const next = new Set(
		spells.filter((held) => spellById(held)?.attribute !== attribute)
	);
	if (id) {
		next.add(id);
	}
	// In one fixed order, so the same item always writes the same link.
	const kept = LOADOUT_SPELLS.filter((spell) => next.has(spell.id));
	return kept.length === 0
		? bare
		: { ...bare, spells: kept.map((spell) => spell.id) };
}

/** The kit with a pick in a slot, or with that slot empty. One copy of an item
 * a merc: it moves here from its old slot. */
export function withItem(
	kit: Kit,
	slot: SlotId,
	pick: KitItem | undefined
): Kit {
	const next: Kit = { ...kit };
	delete next[slot];
	if (!pick) {
		return next;
	}
	for (const other of SLOT_IDS) {
		if (next[other]?.defindex === pick.defindex) {
			delete next[other];
		}
	}
	return { ...next, [slot]: pick };
}

/** Whether any of the taunt slots is filled. */
export const hasTaunt = (kit: Kit): boolean =>
	TAUNT_SLOTS.some((slot) => kit[slot] !== undefined);

/** The kit with a taunt in another slot; what was there takes its place. The
 * random slots move the same way. */
export function moveTaunt<T>(
	kit: Partial<Record<SlotId, T>>,
	from: TauntSlot,
	to: TauntSlot
): Partial<Record<SlotId, T>> {
	const next = { ...kit };
	for (const [slot, item] of [
		[from, kit[to]],
		[to, kit[from]],
	] as const) {
		if (item) {
			next[slot] = item;
		} else {
			delete next[slot];
		}
	}
	return next;
}

/** Whether two cosmetics would sit on the same part of the body. One that
 * doesn't say where it sits could be anywhere. */
export function clash(a: CatalogEntry, b: CatalogEntry): boolean {
	const taken = a.r ?? [];
	const wanted = b.r ?? [];
	return (
		taken.length === 0 ||
		wanted.length === 0 ||
		wanted.some((region) => taken.includes(region))
	);
}

/** The item that takes a slot from `before`: a cosmetic keeps the paint,
 * quality and effect of the one it replaces, and a weapon its look when it
 * turns gold or back. */
export function nextItem(
	slot: SlotId,
	{ australium = false, defindex }: ItemPick,
	before: KitItem | undefined
): KitItem {
	const next: KitItem = { defindex, ...(australium ? { australium } : {}) };
	if (before && sameItem(before, next)) {
		return before;
	}
	if (slotKind(slot) !== "cosmetic") {
		const turned =
			before && sameGun(before, next) && !before.australium === australium;
		return turned ? { ...withGold(before, australium), defindex } : next;
	}
	return {
		defindex,
		...(before?.paint === undefined ? {} : { paint: before.paint }),
		...(before?.quality === undefined ? {} : { quality: before.quality }),
		...(before?.unusual === undefined ? {} : { unusual: before.unusual }),
	};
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

/** What a class walks in with: its own hat. Its weapon slots are empty, so a
 * loadout made for a hat leaves the player's own weapons alone in game. */
export function starterKit(catalog: ClassCatalog, cls: TfClass): Kit {
	const hat = STARTER_HATS[cls];
	return catalogItem(catalog, hat) ? { cosmetic1: { defindex: hat } } : {};
}

/** Whether the 3D merc wears or holds what is in a slot: not a taunt, which
 * he plays (withTaunt), nor the watch on a Spy's arm. */
const onMerc = (slot: SlotId): boolean => !isTauntSlot(slot) && slot !== "pda2";

/** The picks of a kit, for the stage's outfitFor: what the merc wears or
 * holds. */
export function kitPicks(kit: Kit): KitItem[] {
	return SLOT_IDS.flatMap((slot) => (onMerc(slot) ? (kit[slot] ?? []) : []));
}

/** TF2's id of an effect of ours; undefined for one TF2 does not have. */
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

/** The slot whose effect the stage plays: the first cosmetic with one that
 * TF2 puts on a hat. */
export function drawnEffectSlot(kit: Kit): CosmeticSlot | undefined {
	return COSMETIC_SLOTS.find((slot) => {
		const effect = kit[slot]?.unusual;
		return effect !== undefined && effectGroupOf(effect) === "hat";
	});
}

/** What of a worn item the 3D merc does not show; the stage draws the effect
 * of one hat, the crowned one, and a killstreaker in its sheen's colour. */
function undrawnParts(
	item: KitItem,
	entry: CatalogEntry,
	crowned: boolean
): string[] {
	return [
		...(item.skin === undefined || hasPaint(item.skin) ? [] : ["skin"]),
		...(item.festive && !entry.l ? ["Festive"] : []),
		...(item.unusual === undefined || crowned ? [] : ["effect"]),
		...(item.killstreaker === undefined || item.sheen ? [] : ["killstreaker"]),
		...(item.spells === undefined ? [] : ["spells"]),
	];
}

/**
 * What of a kit the 3D merc does not show yet, by name: skins and lights that
 * are not converted yet, effects, a killstreaker with no sheen, spells, hat
 * effects the stage has no drawing of (and any after the first), the watch,
 * the effect of the taunt he shows (`shown`, its slot) and a prop that is not
 * converted yet, that taunt when he can't play it (`plays` false), and items
 * newer than the converted models.
 */
export function notDrawn(
	catalog: ClassCatalog,
	kit: Kit,
	plays = false,
	shown: SlotId = "taunt"
): string[] {
	const crowned = drawnEffectSlot(kit);
	return SLOT_IDS.flatMap((slot) => {
		const item = kit[slot];
		const entry = item && kitEntry(catalog, item);
		if (!entry || (isTauntSlot(slot) && slot !== shown)) {
			return [];
		}
		const missing = isTauntSlot(slot) ? !plays : !onMerc(slot);
		if (missing || entry.nm) {
			return [entry.n];
		}
		const parts = [
			...(entry.np && !hasPropModel(entry, catalog.class, item.defindex)
				? ["prop"]
				: []),
			...undrawnParts(item, entry, slot === crowned),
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
	const own = effectSlot && kit?.[effectSlot]?.unusual;
	const worn = kit !== null && hatEffects(kit).length > 0;
	// By TF2's own number: the stage plays the game's particles for it.
	const alone = effect ? (tfEffectId(effect) ?? effect) : undefined;
	const unusual = worn ? own : alone;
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

/** The merc playing his taunt, by its clip (useTauntClip), in place of his
 * pose, with the prop it has for his class. */
export function withTaunt(
	spec: MercSpec,
	clip: string,
	taunt?: { defindex: number; entry: Pick<CatalogEntry, "np"> }
): MercSpec {
	const act = { clip, taunt: true };
	return taunt && hasPropModel(taunt.entry, spec.cls, taunt.defindex)
		? {
				...spec,
				act,
				items: [...(spec.items ?? []), propItem(spec.cls, taunt.defindex)],
			}
		: { ...spec, act };
}
