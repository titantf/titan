// What a change of the loadout looks like before the server has answered
// (#1533), on the two cached lists that show it: the loadout itself and "where
// is my item worn" (the Equip buttons). Pure; use-loadout.ts saves.
import type {
	ItemDef,
	LoadoutResponse,
	LoadoutSlotDef,
	LoadoutSlotView,
	OwnedWearablesResponse,
} from "@hype/contracts/inventory";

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
	slot: LoadoutSlotDef;
}

export interface SlotChanges {
	changes: SlotChange[];
	preset: number;
}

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

/** Run `edit` on every slot of one preset. */
export const editPreset = (
	data: LoadoutResponse,
	preset: number,
	edit: (view: LoadoutSlotView) => LoadoutSlotView
): LoadoutResponse => ({
	...data,
	presets: data.presets.map((p) =>
		p.preset === preset ? { ...p, slots: p.slots.map(edit) } : p
	),
});

/** The loadout with the changes in their slots. */
export const showSlots = (
	data: LoadoutResponse,
	{ changes, preset }: SlotChanges
): LoadoutResponse =>
	editPreset(data, preset, (view) => {
		const change = changes.find((c) => c.slot.slot === view.slot);
		return change ? changed(view, change) : view;
	});

/** The loadout with the slots as the server answered them. */
export const showAnswers = (
	data: LoadoutResponse,
	{ preset }: SlotChanges,
	answers: LoadoutSlotView[]
): LoadoutResponse =>
	editPreset(
		data,
		preset,
		(view) => answers.find((a) => a.slot === view.slot) ?? view
	);

/** Where each item is worn, with the changes in it. */
export function showWorn(
	data: OwnedWearablesResponse,
	{ changes, preset }: SlotChanges
): OwnedWearablesResponse {
	const slots = new Set(changes.map((c) => c.slot.slot));
	return {
		...data,
		items: data.items.map((item) => {
			const kept = item.worn.filter(
				(w) => w.preset !== preset || !slots.has(w.slot)
			);
			const added = changes
				.filter((c) => c.itemId === item.itemId)
				.map(({ slot }) => ({ label: slot.label, preset, slot: slot.slot }));
			return kept.length === item.worn.length && added.length === 0
				? item
				: { ...item, worn: [...kept, ...added] };
		}),
	};
}
