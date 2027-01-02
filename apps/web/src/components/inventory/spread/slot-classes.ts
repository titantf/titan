// What one titan.tf slot holds on each class and in each preset (#7004), and
// what "Use on" does there. A preset with one set for all classes takes an item
// only for all nine. No React here; the server saves it (presets/slot-copy.ts).

import { plainText } from "@hype/contracts/colour-codes";
import type {
	CopySlotBody,
	LoadoutPresetsResponse,
} from "@hype/contracts/loadout-presets";
import { isMiniHatSlot } from "@hype/contracts/mini-hat-type";
import { PET_SLOT_ID } from "@hype/contracts/pets";
import {
	classOfLayer,
	loadoutLayer,
	presetOfLayer,
} from "@hype/contracts/preset-ids";
import { WEAPON_CLASSES } from "@hype/contracts/weapon-loadout";
import type { TfClass } from "@hype/tf-stage";

import { isFilled, type ShownSlot, slotsIn } from "../loadout-changes";
import { shownSlots } from "../shown-slots";
import type { Step } from "./spread-item";

export type SlotLists = Pick<
	LoadoutPresetsResponse,
	"layers" | "presets" | "slots"
>;

/** What happens to one class in one preset. */
export interface SlotStep extends Pick<Step, "out" | "preset" | "state"> {
	cls: TfClass;
}

export const ALL_CLASSES: readonly TfClass[] = WEAPON_CLASSES.map(
	({ id }) => id
);

/** Has the preset a set for each class? */
export const isPerClass = ({ presets }: SlotLists, preset: number): boolean =>
	presets.find(({ id }) => id === preset)?.perClass === true;

/** The slot as a layer has it. */
export const slotIn = (
	data: SlotLists,
	layer: number,
	slot: number
): ShownSlot | undefined =>
	shownSlots(data, layer).find((view) => view.slot === slot);

/** A pet, and a hat with its effect: another copy is another item. */
const isExactCopySlot = (slot: number): boolean =>
	slot === PET_SLOT_ID || isMiniHatSlot(slot);

const serialOf = (view: ShownSlot) => view.item?.serial ?? null;

function stateOf(pick: ShownSlot, view: ShownSlot | undefined) {
	if (!(view && isFilled(view))) {
		return "free";
	}
	if (pick.random || view.random) {
		return pick.random && view.random ? "has" : "replaces";
	}
	if (pick.item?.itemId !== view.item?.itemId) {
		return "replaces";
	}
	if (serialOf(pick) === serialOf(view)) {
		return "has";
	}
	return isExactCopySlot(pick.slot) ? "replaces" : "look";
}

const outName = (view: ShownSlot | undefined): string =>
	view?.item ? plainText(view.item.name) : "the random item";

/** What "Use on" does to each of these classes, in each of these presets. */
export function slotSteps(
	data: SlotLists,
	pick: ShownSlot,
	presets: readonly number[],
	classes: readonly TfClass[] = ALL_CLASSES
): SlotStep[] {
	const all = classes.length === ALL_CLASSES.length;
	return presets.flatMap((preset) => {
		const perClass = isPerClass(data, preset);
		if (!(perClass || all)) {
			return [];
		}
		return WEAPON_CLASSES.filter(({ id }) => classes.includes(id)).map(
			({ classType, id }) => {
				const view = perClass
					? slotIn(data, loadoutLayer(preset, classType), pick.slot)
					: slotsIn(data, preset).find(({ slot }) => slot === pick.slot);
				const state = stateOf(pick, view);
				return {
					cls: id,
					preset,
					state,
					...(state === "replaces" && { out: outName(view) }),
				};
			}
		);
	});
}

/** The steps that change something. */
export const changing = (steps: readonly SlotStep[]): SlotStep[] =>
	steps.filter(({ state }) => state !== "has");

/** The ones that have the item, with whatever look. */
export const holding = (steps: readonly SlotStep[]): SlotStep[] =>
	steps.filter(({ state }) => state === "has" || state === "look");

/** The other classes that have what this slot holds; none where a preset has
 * one set for all. */
export function alsoOn(
	data: SlotLists,
	layer: number,
	pick: ShownSlot
): TfClass[] {
	const preset = presetOfLayer(layer);
	if (!(isFilled(pick) && isPerClass(data, preset))) {
		return [];
	}
	const own = WEAPON_CLASSES.find(
		({ classType }) => classType === classOfLayer(layer)
	)?.id;
	return holding(slotSteps(data, pick, [preset]))
		.map(({ cls }) => cls)
		.filter((cls) => cls !== own);
}

/** What the server is asked for. */
export const copyBody = (
	from: number,
	{ slot }: Pick<ShownSlot, "slot">,
	classes: readonly TfClass[],
	presets: readonly number[]
): CopySlotBody => ({
	classes: WEAPON_CLASSES.flatMap(({ classType, id }) =>
		classes.includes(id) ? [classType] : []
	),
	from,
	presets: [...new Set(presets)],
	slot,
});
