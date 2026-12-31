// What a class wears on the loadout page (#2024), apart from ./loadout-changes:
// that one is in every page with an Equip button, this only in the loadout.
import type { LoadoutPresetsResponse } from "@hype/contracts/loadout-presets";
import { isMiniHatSlot } from "@hype/contracts/mini-hat-type";
import { otherNameTagSlot } from "@hype/contracts/name-tags";
import { classOfLayer, presetOfLayer } from "@hype/contracts/preset-ids";

import { isFilled, type ShownSlot, slotsIn } from "./loadout-changes";

const itemIn = (view: ShownSlot | undefined) => view?.item ?? view?.rolled;

/**
 * Would a class wear this pick of everyone twice? Its own name tag is not in
 * the other name tag slot too, nor its mini hat copy in another hat slot: the
 * game leaves that slot empty (#5853).
 */
function isDouble(shared: ShownSlot, own: ShownSlot[]): boolean {
	if (isMiniHatSlot(shared.slot)) {
		const serial = shared.item?.serial;
		return (
			Boolean(serial) &&
			own.some((v) => isMiniHatSlot(v.slot) && v.item?.serial === serial)
		);
	}
	const other = otherNameTagSlot(shared.slot);
	const tag = itemIn(shared)?.itemId;
	return (
		other !== null &&
		Boolean(tag) &&
		itemIn(own.find((v) => v.slot === other))?.itemId === tag
	);
}

/** What a class wears: its own picks, and those for all classes elsewhere. */
export function shownSlots(
	data: Pick<LoadoutPresetsResponse, "layers" | "slots">,
	layer: number
): ShownSlot[] {
	const own = slotsIn(data, layer);
	if (classOfLayer(layer) === 0) {
		return own;
	}
	const all = slotsIn(data, presetOfLayer(layer));
	return own.map((view, i) => {
		const other = all[i];
		return isFilled(view) || !(other && isFilled(other)) || isDouble(other, own)
			? view
			: { ...other, shared: true };
	});
}
