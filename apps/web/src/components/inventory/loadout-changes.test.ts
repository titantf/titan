/// <reference types="bun" />
// What the loadout shows on the tap, before the server has answered (#1533).
import { describe, expect, test } from "bun:test";

import { showAnswers, showSlots, showWorn } from "./loadout-changes";
import type { ItemDef, LoadoutResponse, LoadoutSlotView } from "./types";

const item = (itemId: string) =>
	({ itemId, name: itemId, quality: "Rare" }) as ItemDef;
const slot = (id: number, worn: string | null): LoadoutSlotView => ({
	category: "Emote",
	favourite: false,
	group: "Emotes",
	item: worn ? item(worn) : null,
	label: `Emote ${id}`,
	poolSize: null,
	random: false,
	rolled: null,
	slot: id,
});
const LOADOUT: LoadoutResponse = {
	activePreset: 0,
	presets: [0, 1].map((preset) => ({
		preset,
		slots: [slot(1, "dance"), slot(2, null)],
	})),
};
const itemsOf = (data: LoadoutResponse, preset: number) =>
	data.presets[preset]?.slots.map((s) => s.item?.itemId ?? null);

describe("the loadout", () => {
	test("an item is in its slot of that preset only", () => {
		const data = showSlots(LOADOUT, {
			changes: [
				{ body: { inventoryId: "1" }, item: item("wave"), slot: slot(2, null) },
			],
			preset: 1,
		});
		expect(itemsOf(data, 0)).toEqual(["dance", null]);
		expect(itemsOf(data, 1)).toEqual(["dance", "wave"]);
	});

	test("two bubbles swap in one step", () => {
		const data = showSlots(LOADOUT, {
			changes: [
				{
					body: { inventoryId: "1" },
					item: item("dance"),
					slot: slot(2, null),
				},
				{ body: null, slot: slot(1, "dance") },
			],
			preset: 0,
		});
		expect(itemsOf(data, 0)).toEqual([null, "dance"]);
	});

	test("Random shows as random, and the roll comes with the answer", () => {
		const vars = {
			changes: [
				{
					body: { random: true } as const,
					poolSize: 3,
					slot: slot(1, "dance"),
				},
			],
			preset: 0,
		};
		const shown = showSlots(LOADOUT, vars).presets[0]?.slots[0];
		expect(shown).toMatchObject({ item: null, poolSize: 3, random: true });
		const rolled = { ...slot(1, null), random: true, rolled: item("wave") };
		const saved = showAnswers(LOADOUT, vars, [rolled]).presets[0]?.slots[0];
		expect(saved?.rolled?.itemId).toBe("wave");
	});

	test("an item whose picture is not known leaves the slot as it is", () => {
		const data = showSlots(LOADOUT, {
			changes: [
				{ body: { inventoryId: "1" }, itemId: "wave", slot: slot(1, "dance") },
			],
			preset: 0,
		});
		expect(itemsOf(data, 0)).toEqual(["dance", null]);
	});
});

test("the Equip buttons follow: the new item is worn, the old one is not", () => {
	const worn = [{ label: "Emote 1", preset: 0, slot: 1 }];
	const data = showWorn(
		{
			activePreset: 0,
			items: [
				{ id: "1", itemId: "dance", slots: [1, 2], worn },
				{ id: "2", itemId: "wave", slots: [1, 2], worn: [] },
			],
		},
		{
			changes: [
				{ body: { inventoryId: "2" }, itemId: "wave", slot: slot(1, "dance") },
			],
			preset: 0,
		}
	);
	expect(data.items.map((i) => i.worn)).toEqual([[], worn]);
});
