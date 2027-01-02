// One item on many classes and presets (#1912): which classes can wear it,
// where it goes on each, what it replaces, and the change to save with the one
// that puts everything back. No React here.

import { presetLetter } from "@hype/contracts/preset-ids";
import { titanTauntOf } from "@hype/contracts/taunts";
import { killstreakFor } from "@hype/contracts/tf2-creations/loadout-item";
import type { PresetChange } from "@hype/contracts/tf2-creations/preset-changes";
import { spellsFor } from "@hype/contracts/tf2-creations/spells";
import { sameWeapon } from "@hype/contracts/tf2-items/look";
import {
	type ClassCatalog,
	catalogItem,
	TF_CLASSES,
	type TfClass,
} from "@hype/tf-stage";

import { CLASSES } from "@/components/tf2/classes";
import { kitEntry, sameGun } from "@/components/tf2/gold-items";
import { wornName } from "@/components/tf2/item-quality";
import {
	COSMETIC_SLOTS,
	clash,
	isWeaponSlot,
	type Kit,
	type KitItem,
	SLOT_IDS,
	type SlotId,
	savedSlot,
	slotKind,
	type WeaponSlot,
	withItem,
} from "@/components/tf2/loadout-kit";
import {
	kitPayload,
	sameLook,
} from "@/components/tf2/loadouts/loadout-payload";
import { type Dressed, withoutRandom } from "@/components/tf2/random-slots";
import {
	isTauntSlot,
	TAUNT_SLOTS,
	type TauntSlot,
} from "@/components/tf2/taunt-slots";

import type { ClassWear } from "../class-wear";

export type Catalogs = Readonly<Record<TfClass, ClassCatalog>>;

type FitSlot = WeaponSlot | "cosmetic" | "taunt";

/** The item as one class wears it, and the kind of slot it goes in there: a
 * Shotgun is the Engineer's primary and the Pyro's secondary. */
export interface Fit {
	item: KitItem;
	slot: FitSlot;
	/** The slot a taunt comes from: it goes in the same number elsewhere. */
	taunt?: TauntSlot;
}

export type Fits = Readonly<Partial<Record<TfClass, Fit>>>;

/** The cosmetic slot to use on a class that wears three already. */
export type Replace = Readonly<Partial<Record<TfClass, SlotId>>>;

/** The change and, for Undo, the one that puts back what was there. */
export interface Swap {
	back: PresetChange;
	change: PresetChange;
}

/** What the panel with the classes starts with. */
export interface SpreadStart {
	/** All presets, not only the open one. */
	every: boolean;
	ticked: readonly TfClass[];
}

/** What happens to one class in one preset. */
export interface Step {
	cls: TfClass;
	/** All three cosmetic slots hold something else: the player can choose. */
	full: boolean;
	kit: Kit;
	/** The item that makes room, by name. */
	out?: string;
	preset: number;
	slot: SlotId;
	/** "has": worn with this look already. "look": worn, with another look. */
	state: "free" | "has" | "look" | "replaces";
	/** Undefined when nothing changes. */
	swap?: Swap;
}

/** The item with only what this class can have on it: a spell made for the
 * weapon of another class stays behind, as in TF2. */
function madeFor(
	cls: TfClass,
	slot: FitSlot,
	{ killstreak, killstreaker, sheen, spells = [], ...bare }: KitItem
): KitItem {
	const can = spellsFor(cls, slot).map(({ id }) => id);
	const left = spells.filter((id) => can.includes(id));
	return {
		...bare,
		...killstreakFor(slot, { killstreak, killstreaker, sheen }),
		...(left.length > 0 ? { spells: left } : {}),
	};
}

/** The slot of a class's item list, when it is one for this kind of item. */
function slotFor(from: SlotId, listed: string | undefined): FitSlot | null {
	const kind = slotKind(from);
	if (kind === "weapon") {
		return listed !== undefined && isWeaponSlot(listed) ? listed : null;
	}
	return listed === kind ? kind : null;
}

/** The item on a class, or undefined when TF2 has it on none of its slots. A
 * weapon can have another number there: every class has its own Shotgun. */
function fitFor(
	cls: TfClass,
	catalog: ClassCatalog,
	item: KitItem,
	from: SlotId
): Fit | undefined {
	const numbers =
		slotKind(from) === "weapon"
			? [item.defindex, ...sameWeapon(item.defindex)]
			: [item.defindex];
	for (const defindex of numbers) {
		const slot = slotFor(from, catalogItem(catalog, defindex)?.s);
		if (slot) {
			return {
				item: madeFor(cls, slot, { ...item, defindex }),
				slot,
				...(isTauntSlot(from) ? { taunt: from } : {}),
			};
		}
	}
}

/** The item on each class that can wear it. `from` is the slot it is in now. */
export function fitsOf(catalogs: Catalogs, item: KitItem, from: SlotId): Fits {
	const fits: Partial<Record<TfClass, Fit>> = {};
	for (const cls of TF_CLASSES) {
		const fit = fitFor(cls, catalogs[cls], item, from);
		if (fit) {
			fits[cls] = fit;
		}
	}
	return fits;
}

/** No other class can have the item, as the list of its own class says. Every
 * number of a stock weapon counts: the Shotgun of a class is only for that
 * class, but the one that can be renamed is for four. */
export function isForOneClass(
	catalog: ClassCatalog,
	{ defindex }: Pick<KitItem, "defindex">
): boolean {
	const listed = sameWeapon(defindex).flatMap(
		(number) => catalogItem(catalog, number) ?? []
	);
	return listed.length > 0 && listed.every(({ c }) => c === 1);
}

/** The slot of a kit that holds this item, with whatever look. */
const slotWith = (kit: Kit, item: KitItem): SlotId | undefined =>
	SLOT_IDS.find((slot) => {
		const worn = kit[slot];
		return worn !== undefined && sameGun(worn, item);
	});

/** The items the player picked for good. What a random slot holds is only for
 * when it has nothing to pick (#2285). */
function fixedKit({ kit, random }: ClassWear): Kit {
	const fixed: Kit = { ...kit };
	for (const slot of SLOT_IDS) {
		if (random[slot]) {
			delete fixed[slot];
		}
	}
	return fixed;
}

const isFree = ({ kit, random }: ClassWear, slot: SlotId): boolean =>
	!(kit[slot] || random[slot]);

const keptAt = ({ kept }: ClassWear, slot: SlotId) =>
	isWeaponSlot(slot) ? kept[slot] : undefined;

/** The three cosmetic slots are taken, none of them by this item. */
const isFull = (wear: ClassWear, { item, slot }: Fit): boolean =>
	slot === "cosmetic" &&
	!COSMETIC_SLOTS.some((id) => isFree(wear, id)) &&
	slotWith(fixedKit(wear), item) === undefined;

/** The cosmetic that makes room: the one on the same part of the body, else
 * the last that is not random. */
function crowded(
	wear: ClassWear,
	item: KitItem,
	catalog: ClassCatalog
): SlotId {
	const kit = fixedKit(wear);
	const entry = kitEntry(catalog, item);
	return (
		COSMETIC_SLOTS.find((slot) => {
			const worn = kit[slot] && kitEntry(catalog, kit[slot]);
			// One that does not say where it sits says nothing here.
			return worn?.r?.length && entry?.r?.length && clash(worn, entry);
		}) ??
		COSMETIC_SLOTS.findLast((slot) => kit[slot]) ??
		"cosmetic3"
	);
}

/** Where a taunt goes: the slot it is in already, else the same number, else
 * a free one. With none free it takes the place of the same number. */
function tauntTarget(wear: ClassWear, { item, taunt = "taunt" }: Fit): SlotId {
	return (
		slotWith(fixedKit(wear), item) ??
		[taunt, ...TAUNT_SLOTS].find((slot) => isFree(wear, slot)) ??
		taunt
	);
}

function targetOf(
	wear: ClassWear,
	fit: Fit,
	catalog: ClassCatalog,
	wanted: SlotId | undefined
): SlotId {
	if (fit.slot === "taunt") {
		return tauntTarget(wear, fit);
	}
	if (fit.slot !== "cosmetic") {
		return fit.slot;
	}
	return (
		slotWith(fixedKit(wear), fit.item) ??
		COSMETIC_SLOTS.find((slot) => isFree(wear, slot)) ??
		wanted ??
		crowded(wear, fit.item, catalog)
	);
}

/** The class with other items; `slot` loses the weapon kept there. */
function swapTo(wear: ClassWear, next: Dressed, slot?: SlotId): Swap {
	const { cls, held, preset } = wear;
	const hand = slot && keptAt(wear, slot);
	const change = (
		{ kit, random }: Dressed,
		inventoryId: string | null
	): PresetChange => ({
		...(hand ? { kept: [{ inventoryId, slot: hand.place }] } : {}),
		payload: kitPayload(cls, held, kit, random),
		preset,
	});
	return {
		back: change(wear, hand?.inventoryId ?? null),
		change: change(next, null),
	};
}

function stateOf(
	before: KitItem | undefined,
	item: KitItem,
	kept: boolean
): Step["state"] {
	if (kept) {
		return "replaces";
	}
	if (!before) {
		return "free";
	}
	if (!sameGun(before, item)) {
		return "replaces";
	}
	return sameLook(before, item) ? "has" : "look";
}

function outName(catalog: ClassCatalog, item: KitItem | undefined) {
	const entry = item && kitEntry(catalog, item);
	return item && entry ? wornName(item, entry.n) : undefined;
}

function stepFor(
	wear: ClassWear,
	fit: Fit,
	catalog: ClassCatalog,
	wanted: SlotId | undefined
): Step {
	const slot = targetOf(wear, fit, catalog, wanted);
	const isRandom = wear.random[slot] !== undefined;
	const before = isRandom ? undefined : wear.kit[slot];
	const kept = keptAt(wear, slot);
	const state = stateOf(before, fit.item, isRandom || kept !== undefined);
	const old = isRandom ? "the random items" : outName(catalog, before);
	return {
		cls: wear.cls,
		full: isFull(wear, fit),
		kit: fixedKit(wear),
		preset: wear.preset,
		slot,
		state,
		...(state === "replaces" && {
			out: kept?.name ?? old ?? "another item",
		}),
		...(state !== "has" && {
			swap: swapTo(
				wear,
				{
					kit: withItem(wear.kit, slot, fit.item),
					random: withoutRandom(wear.random, slot),
				},
				slot
			),
		}),
	};
}

/** What "Use on" does to each of these classes that can wear the item. */
export const stepsFor = ({
	catalogs,
	fits,
	replace = {},
	wears,
}: {
	catalogs: Catalogs;
	fits: Fits;
	replace?: Replace;
	wears: readonly ClassWear[];
}): Step[] =>
	wears.flatMap((wear) => {
		const fit = fits[wear.cls];
		return fit
			? [stepFor(wear, fit, catalogs[wear.cls], replace[wear.cls])]
			: [];
	});

export const swapsOf = (steps: readonly Step[]): Swap[] =>
	steps.flatMap(({ swap }) => swap ?? []);

/** Takes the item off every one of these classes that wears it. */
export const offSwaps = (wears: readonly ClassWear[], item: KitItem): Swap[] =>
	wears.flatMap((wear) => {
		const slot = slotWith(fixedKit(wear), item);
		const { kit, random } = wear;
		return slot
			? [swapTo(wear, { kit: withItem(kit, slot, undefined), random })]
			: [];
	});

/** Gives the item the same look on every other class that wears it. */
export const lookSwaps = (wears: readonly ClassWear[], item: KitItem): Swap[] =>
	wears.flatMap((wear) => {
		const { kit, random } = wear;
		const slot = slotWith(fixedKit(wear), item);
		const worn = slot && kit[slot];
		const kind = slot && slotFor(slot, savedSlot(slot));
		if (!(slot && worn && kind)) {
			return [];
		}
		const next = madeFor(wear.cls, kind, { ...item, defindex: worn.defindex });
		return sameLook(worn, next)
			? []
			: [swapTo(wear, { kit: withItem(kit, slot, next), random })];
	});

/** The classes that wear the item in game: a weapon kept in MvM hides the one
 * under it. */
export const wearersOf = (
	wears: readonly ClassWear[],
	item: KitItem
): TfClass[] =>
	wears
		.filter((wear) => {
			const slot = slotWith(fixedKit(wear), item);
			return slot !== undefined && !keptAt(wear, slot);
		})
		.map(({ cls }) => cls);

/** For each slot of a class, the other classes that wear the same item. */
export function othersIn(
	wears: readonly ClassWear[],
	cls: TfClass
): Partial<Record<SlotId, TfClass[]>> {
	const others = wears.filter((wear) => wear.cls !== cls);
	const own = wears.find((wear) => wear.cls === cls);
	const kit = own ? fixedKit(own) : {};
	const shown: Partial<Record<SlotId, TfClass[]>> = {};
	for (const slot of SLOT_IDS) {
		const item = kit[slot];
		if (item) {
			shown[slot] = wearersOf(others, item);
		}
	}
	return shown;
}

/** What the words need of a step. */
type Said = Pick<Step, "out" | "preset" | "state">;

const SAYS = {
	free: () => "Goes in a free slot",
	has: () => "Has it already",
	look: () => "Has it, and gets this look",
	replaces: ({ out }: Said) => `Takes the place of ${out}`,
} as const satisfies Record<Step["state"], (step: Said) => string>;

/** What happens to one class, in words: one line, or one for each thing that
 * happens in some of the presets, with their names. */
export function stepLines(
	steps: readonly Said[],
	nameOf: (preset: number) => string = presetLetter
): string[] {
	const presets = new Map<string, string[]>();
	for (const step of steps) {
		const says = SAYS[step.state](step);
		presets.set(says, [...(presets.get(says) ?? []), nameOf(step.preset)]);
	}
	return [...presets].map(([says, names]) =>
		presets.size === 1 ? says : `${names.join(", ")}: ${says}`
	);
}

/** The classes the item is not made for, in words. */
export function cantText(
	fits: Fits,
	{ defindex }: Pick<KitItem, "defindex">
): string | undefined {
	const names = CLASSES.filter(({ id }) => !fits[id]).map(({ name }) => name);
	const cant = titanTauntOf(defindex)
		? "Can't dance it"
		: "Can't have it in TF2";
	return names.length > 0 ? `${cant}: ${names.join(", ")}.` : undefined;
}

/** "3 classes", and in how many presets when there are more. */
export const countWords = (classes: number, presets: number): string =>
	`${classes} ${classes === 1 ? "class" : "classes"}${
		presets > 1 ? ` in ${presets} presets` : ""
	}`;

export const countText = (swaps: readonly Swap[]): string =>
	countWords(
		new Set(swaps.map(({ change }) => change.payload.class)).size,
		new Set(swaps.map(({ change }) => change.preset)).size
	);
