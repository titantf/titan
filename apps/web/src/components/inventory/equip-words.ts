// Words and defaults of the equip step (equip-panel.tsx, #1498).
import {
	DEATH_RAGDOLL_SLOT_ID,
	KILL_RAGDOLL_SLOT_ID,
} from "@hype/contracts/death-ragdolls";
import type { WornSlot } from "@hype/contracts/inventory";
import { PRESETS } from "./constants";
import type { LoadoutSlotDef, LoadoutSlotView } from "./types";

export const loadoutName = (preset: number): string =>
	`Loadout ${PRESETS[preset] ?? "A"}`;

/** A Death Ragdoll goes on your own body, your kills, or both (#1485). */
export const isRagdoll = (slots: LoadoutSlotDef[]): boolean =>
	slots.some((s) => s.slot === DEATH_RAGDOLL_SLOT_ID);
export const BOTH_RAGDOLL_SLOTS = [DEATH_RAGDOLL_SLOT_ID, KILL_RAGDOLL_SLOT_ID];

const isFree = (view: LoadoutSlotView | undefined): boolean =>
	Boolean(view && !(view.item || view.random));

/**
 * The slot picked at first: where the item already is, the only one, a
 * ragdoll's own body, or else the first free slot of its first group. None
 * when that group is full: then the player picks what to replace.
 */
export function suggestSlots(
	slots: LoadoutSlotDef[],
	views: LoadoutSlotView[] | undefined,
	itemId: string
): number[] {
	const viewOf = (slot: number) => views?.find((v) => v.slot === slot);
	const here = slots.find((s) => viewOf(s.slot)?.item?.itemId === itemId);
	if (here) {
		return [here.slot];
	}
	const [first] = slots;
	if (first && (slots.length === 1 || isRagdoll(slots))) {
		return [first.slot];
	}
	const free = slots.find(
		(s) => s.group === first?.group && isFree(viewOf(s.slot))
	);
	return free ? [free.slot] : [];
}

/** The equip button: "Equip in Loadout A, Emote 3". */
export function equipLabel({
	already,
	picked,
	preset,
}: {
	/** The item is in the picked slots now. */
	already: boolean;
	picked: LoadoutSlotDef[];
	preset: number;
}): string {
	const [first] = picked;
	if (!first) {
		return "Pick a slot";
	}
	const where = picked.length > 1 ? "both slots" : first.label;
	return `${already ? "Equipped" : "Equip"} in ${loadoutName(preset)}, ${where}`;
}

/** "A, Emote 3 +1": the loadout in use first, then how many more places. */
export function wornText(worn: WornSlot[], activePreset: number): string {
	const first = worn.find((w) => w.preset === activePreset) ?? worn[0];
	if (!first) {
		return "";
	}
	const more = worn.length > 1 ? ` +${worn.length - 1}` : "";
	return `${PRESETS[first.preset] ?? "A"}, ${first.label}${more}`;
}

export interface InGameUse {
	/** A console line that binds it to a key. */
	bind: string;
	/** What to type, and where. */
	text: string;
}

/** Loadout groups used by a command, with the slot's number from 1 to 8. */
const COMMANDS: Record<string, (n: number) => InGameUse> = {
	"Battle Cries": (n) => ({
		bind: `bind f1 "bc ${n}"`,
		text: `In game: type bc ${n} in the console.`,
	}),
	"Chat Bubbles": (n) => ({
		bind: `bind f1 "sm_cb ${n}"`,
		text: `In game: type !cb ${n} in the chat, or !cb and then press ${n}.`,
	}),
	Emotes: (n) => ({
		bind: `bind f1 "em ${n}"`,
		text: `In game: type em ${n} in the console, or em to pick from a list.`,
	}),
	Sprays: () => ({
		bind: 'bind f1 "sprays"',
		text: "In game: type sprays in the console, then pick one.",
	}),
};

/** How to use the item in game once it is in `slot`. Null: nothing to type. */
export function inGameUse(
	slots: LoadoutSlotDef[],
	slot: number | undefined
): InGameUse | null {
	const target = slots.find((s) => s.slot === slot) ?? slots[0];
	const command = target ? COMMANDS[target.group] : undefined;
	if (!(target && command)) {
		return null;
	}
	const group = slots.filter((s) => s.group === target.group);
	return command(group.indexOf(target) + 1);
}
