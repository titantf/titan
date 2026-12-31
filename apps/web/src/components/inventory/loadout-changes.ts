// What a change of the loadout looks like before the server has answered
// (#1533), on the two cached lists that show it: the loadout itself and "where
// is my item worn" (the Equip buttons). Pure; use-loadout.ts saves.
import type {
	ItemDef,
	LoadoutSlotDef,
	LoadoutSlotView,
	OwnedWearablesResponse,
} from "@hype/contracts/inventory";
import type {
	LoadoutPresetsResponse,
	SetServerPresetResponse,
} from "@hype/contracts/loadout-presets";
import { isMiniHatSlot } from "@hype/contracts/mini-hat-type";
import { classOfLayer, presetOfLayer } from "@hype/contracts/preset-ids";

/** One slot to change: what is sent, and what is shown meanwhile. */
export interface SlotChange {
	/** An owned copy, a random favourite, or null to empty the slot. */
	body: { inventoryId: string } | { random: true } | null;
	/** The item going in, where all of it is known. */
	item?: ItemDef;
	/** Its item id, enough for the Equip buttons. */
	itemId?: string;
	/** Random: how many favourites fit, when known. */
	poolSize?: number | null;
	/** The serial of the copy going in, where it is known. */
	serial?: number | null;
	slot: LoadoutSlotDef;
}

export interface SlotChanges {
	changes: SlotChange[];
	/** The preset, or the layer of one class of it (#2024). */
	preset: number;
}

/** A saved slot, with the slot of the same preset its item was taken out of. */
export type SlotAnswer = LoadoutSlotView & { movedFrom?: number | null };

/** The slot with nothing in it. */
export const emptied = (view: LoadoutSlotView): LoadoutSlotView => ({
	...view,
	favourite: false,
	item: null,
	poolSize: null,
	random: false,
	rolled: null,
});

function changed(view: LoadoutSlotView, change: SlotChange): LoadoutSlotView {
	if (change.body === null) {
		return emptied(view);
	}
	if ("random" in change.body) {
		const poolSize = change.poolSize ?? null;
		return { ...emptied(view), poolSize, random: true };
	}
	// Without the item there is nothing true to draw: the reload shows it.
	return change.item ? { ...emptied(view), item: change.item } : view;
}

export const isFilled = (view: LoadoutSlotView): boolean =>
	Boolean(view.item) || view.random;

const EMPTY = {
	favourite: false,
	item: null,
	poolSize: null,
	random: false,
	rolled: null,
} as const;

/** Every slot of a layer: the server sends only the ones with a pick. */
export function slotsIn(
	{ layers, slots }: Pick<LoadoutPresetsResponse, "layers" | "slots">,
	layer: number
): LoadoutSlotView[] {
	const filled = new Map((layers[layer] ?? []).map((v) => [v.slot, v]));
	return slots.map((def) => filled.get(def.slot) ?? { ...def, ...EMPTY });
}

/** A slot as a class has it. */
export type ShownSlot = LoadoutSlotView & {
	/** The class has no pick of its own here: this is the one for all. */
	shared?: true;
};

/** Run `edit` on every slot of one layer. */
export const editLayer = <
	T extends Pick<LoadoutPresetsResponse, "layers" | "slots">,
>(
	data: T,
	layer: number,
	edit: (view: LoadoutSlotView) => LoadoutSlotView
): T => ({
	...data,
	layers: {
		...data.layers,
		[layer]: slotsIn(data, layer).map(edit).filter(isFilled),
	},
});

/**
 * Does the copy in this slot move to another one? One mini hat copy is in one
 * of the hat slots at most (#1998); two of the same hat are two copies.
 */
const movesAway = (view: LoadoutSlotView, changes: SlotChange[]): boolean => {
	const serial = view.item?.serial;
	return (
		isMiniHatSlot(view.slot) &&
		Boolean(serial) &&
		changes.some((c) => isMiniHatSlot(c.slot.slot) && c.serial === serial)
	);
};

/** The loadout with the changes in their slots. */
export const showSlots = (
	data: LoadoutPresetsResponse,
	{ changes, preset }: SlotChanges
): LoadoutPresetsResponse =>
	editLayer(data, preset, (view) => {
		const change = changes.find((c) => c.slot.slot === view.slot);
		if (change) {
			return changed(view, change);
		}
		return movesAway(view, changes) ? emptied(view) : view;
	});

/**
 * The loadout with the slots as the server answered them. What moved to one of
 * them is out of its old slot.
 */
export const showAnswers = (
	data: LoadoutPresetsResponse,
	{ preset }: SlotChanges,
	answers: SlotAnswer[]
): LoadoutPresetsResponse =>
	editLayer(data, preset, (view) => {
		const answer = answers.find((a) => a.slot === view.slot);
		if (answer) {
			return answer;
		}
		return answers.some((a) => a.movedFrom === view.slot)
			? emptied(view)
			: view;
	});

/** The loadout with a server's preset (#169) set, or taken off with null. */
export function showServerPreset(
	data: LoadoutPresetsResponse,
	{ preset, serverId }: SetServerPresetResponse
): LoadoutPresetsResponse {
	const { [serverId]: _before, ...others } = data.serverPresets;
	return {
		...data,
		serverPresets: preset === null ? others : { ...others, [serverId]: preset },
	};
}

/** Where each item is worn, with the changes in it. */
export function showWorn(
	data: OwnedWearablesResponse,
	{ changes, preset: layer }: SlotChanges
): OwnedWearablesResponse {
	const preset = presetOfLayer(layer);
	// A class pick (#2024) takes nothing off the other classes: what the slot
	// held for them is only known after the reload.
	const slots = new Set(
		classOfLayer(layer) ? [] : changes.map((c) => c.slot.slot)
	);
	return {
		...data,
		items: data.items.map((item) => {
			const kept = item.worn.filter(
				(w) => w.preset !== preset || !slots.has(w.slot)
			);
			const added = changes
				.filter(
					({ itemId, slot }) =>
						itemId === item.itemId &&
						!kept.some((w) => w.preset === preset && w.slot === slot.slot)
				)
				.map(({ slot }) => ({ label: slot.label, preset, slot: slot.slot }));
			return kept.length === item.worn.length && added.length === 0
				? item
				: { ...item, worn: [...kept, ...added] };
		}),
	};
}
