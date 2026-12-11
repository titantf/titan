/// <reference types="bun" />

// "Random Item" loadout slots on the website: the empty-pool warning and the
// slot name that says which favourite the game uses now.

import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import {
	EMPTY_POOL_WARNING,
	EmptyPoolNote,
	isEmptyRandom,
	slotText,
} from "./loadout-slot-tile";
import type { ItemDef, LoadoutSlotView } from "./types";

const trailItem: ItemDef = {
	description: "",
	function: "",
	image: "",
	itemId: "64b000000000000000000001",
	legacyId: null,
	limited: false,
	name: "Fire Trail",
	price: 0,
	quality: "Unique",
	sale: 0,
	type: "Trail",
};

const slot = (over: Partial<LoadoutSlotView>): LoadoutSlotView => ({
	category: "Trail",
	favourite: false,
	group: "Cosmetics",
	item: null,
	label: "Trail",
	poolSize: null,
	random: false,
	rolled: null,
	slot: 16,
	...over,
});

describe("random slot with no favourite that fits", () => {
	const empty = slot({ poolSize: 0, random: true });

	test("is flagged and warned about under its group", () => {
		expect(isEmptyRandom(empty)).toBe(true);
		const html = renderToStaticMarkup(<EmptyPoolNote slots={[empty]} />);
		expect(html).toContain('role="status"');
		expect(html).toContain(`Trail: ${EMPTY_POOL_WARNING}`);
		expect(EMPTY_POOL_WARNING).toBe(
			"No favourite items fit this slot, favourite some first."
		);
	});

	test("several empty slots share one line", () => {
		const badge = slot({ label: "Badge", poolSize: 0, random: true, slot: 10 });
		const html = renderToStaticMarkup(<EmptyPoolNote slots={[empty, badge]} />);
		expect(html).toContain(
			"Trail, Badge: No favourite items fit these slots, favourite some first."
		);
	});

	test("says the slot has nothing yet", () => {
		expect(slotText(empty)).toBe("Trail: Random Item (now nothing yet)");
	});
});

describe("random slot with a pool", () => {
	const filled = slot({ poolSize: 2, random: true, rolled: trailItem });

	test("is not warned about", () => {
		expect(isEmptyRandom(filled)).toBe(false);
		expect(renderToStaticMarkup(<EmptyPoolNote slots={[filled]} />)).toBe("");
	});

	test("names the rolled favourite", () => {
		expect(slotText(filled)).toBe("Trail: Random Item (now Unique Fire Trail)");
	});

	test("plain slots never warn", () => {
		const plain = slot({ item: trailItem });
		expect(isEmptyRandom(plain)).toBe(false);
		expect(isEmptyRandom(slot({}))).toBe(false);
		expect(slotText(plain)).toBe("Trail: Unique Fire Trail");
	});
});
