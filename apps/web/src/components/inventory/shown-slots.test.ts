/// <reference types="bun" />
// A class never shows one name tag or one mini hat twice (#5853): the game
// leaves the slot of everyone's pick empty.
import { describe, expect, test } from "bun:test";
import { PET_HAT_SLOT_IDS } from "@hype/contracts/mini-hat-type";
import { NAME_TAG_SLOT } from "@hype/contracts/name-tags";
import { loadoutLayer } from "@hype/contracts/preset-ids";

import { sampleLoadout } from "./sample-loadout";
import { shownSlots } from "./shown-slots";
import type { ItemCopyDef, LoadoutSlotView } from "./types";

const MEDIC = loadoutLayer(0, 7);

const slot = (
	id: number,
	itemId: string | null,
	serial?: number
): LoadoutSlotView => ({
	category: "Test",
	favourite: false,
	group: "Test",
	item: itemId
		? ({ itemId, name: itemId, quality: "Rare", serial } as ItemCopyDef)
		: null,
	label: `Slot ${id}`,
	poolSize: null,
	random: false,
	rolled: null,
	slot: id,
});

/** What Medic shows in `at`: the item, and if it is the one for all. */
const medicIn = (
	at: number,
	everyone: LoadoutSlotView[],
	medic: LoadoutSlotView[]
) => {
	const view = shownSlots(
		sampleLoadout({ 0: everyone, [MEDIC]: medic }),
		MEDIC
	).find((one) => one.slot === at);
	return [view?.item?.itemId ?? null, view?.shared ?? false];
};

describe("everyone's pick in a slot the class left empty", () => {
	const { back, front } = NAME_TAG_SLOT;
	const [low, high] = PET_HAT_SLOT_IDS;

	test("is empty when the class has the same tag on the other side", () => {
		const everyone = [slot(back, "pro")];
		expect(medicIn(back, everyone, [slot(front, "pro")])).toEqual([
			null,
			false,
		]);
		expect(medicIn(back, everyone, [slot(front, "noob")])).toEqual([
			"pro",
			true,
		]);
	});

	test("is empty when the class has that mini hat in another slot", () => {
		const everyone = [slot(low, "dueler", 7)];
		expect(medicIn(low, everyone, [slot(high, "dueler", 7)])).toEqual([
			null,
			false,
		]);
		// Two copies of one hat are two hats.
		expect(medicIn(low, everyone, [slot(high, "dueler", 8)])).toEqual([
			"dueler",
			true,
		]);
	});
});
