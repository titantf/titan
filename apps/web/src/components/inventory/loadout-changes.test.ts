/// <reference types="bun" />
// What the loadout shows on the tap, before the server has answered (#1533).
import { describe, expect, test } from "bun:test";
import {
	BUILDING_HAT_SLOT_IDS,
	PET_HAT_SLOT_IDS,
} from "@hype/contracts/mini-hats";
import { loadoutLayer } from "@hype/contracts/preset-ids";

import {
	showAnswers,
	showServerPreset,
	showSlots,
	showWorn,
	slotsIn,
} from "./loadout-changes";
import { sampleLoadout } from "./sample-loadout";
import { shownSlots } from "./shown-slots";
import type {
	ItemCopyDef,
	LoadoutPresetsResponse,
	LoadoutSlotView,
} from "./types";

const item = (itemId: string, serial?: number) =>
	({ itemId, name: itemId, quality: "Rare", serial }) as ItemCopyDef;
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
const PICKS = [slot(1, "dance"), slot(2, null)];
const LOADOUT = sampleLoadout({ 0: PICKS, 1: PICKS });
const itemsOf = (data: LoadoutPresetsResponse, layer: number) =>
	slotsIn(data, layer).map((s) => s.item?.itemId ?? null);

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
		const [shown] = slotsIn(showSlots(LOADOUT, vars), 0);
		expect(shown).toMatchObject({ item: null, poolSize: 3, random: true });
		const rolled = { ...slot(1, null), random: true, rolled: item("wave") };
		const [saved] = slotsIn(showAnswers(LOADOUT, vars, [rolled]), 0);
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

describe("picks per class (#2024)", () => {
	const SCOUT = loadoutLayer(0, 1);
	const vars = {
		changes: [
			{ body: { inventoryId: "1" }, item: item("wave"), slot: slot(1, null) },
		],
		preset: SCOUT,
	};

	test("a pick for one class changes no other class", () => {
		const data = showSlots(LOADOUT, vars);
		expect(itemsOf(data, SCOUT)).toEqual(["wave", null]);
		expect(itemsOf(data, 0)).toEqual(["dance", null]);
		expect(itemsOf(data, loadoutLayer(0, 2))).toEqual([null, null]);
	});

	test("a class without its own pick shows the one for all", () => {
		const shown = (layer: number) =>
			shownSlots(showSlots(LOADOUT, vars), layer).map((view) => [
				view.item?.itemId ?? null,
				view.shared ?? false,
			]);
		expect(shown(SCOUT)).toEqual([
			["wave", false],
			[null, false],
		]);
		expect(shown(loadoutLayer(0, 2))).toEqual([
			["dance", true],
			[null, false],
		]);
		expect(shown(0)[0]).toEqual(["dance", false]);
	});

	test("the pick taken out again shows the one for all", () => {
		const own = showSlots(LOADOUT, vars);
		const data = showSlots(own, {
			changes: [{ body: null, slot: slot(1, "wave") }],
			preset: SCOUT,
		});
		expect(shownSlots(data, SCOUT)[0]).toMatchObject({
			item: { itemId: "dance" },
			shared: true,
		});
	});
});

describe("mini hats (#1998)", () => {
	const hat = (id: number, serial: number | null): LoadoutSlotView => ({
		...slot(id, null),
		category: "Mini Hat",
		item: serial ? item("dueler", serial) : null,
	});
	const [petHat, , topPetHat] = PET_HAT_SLOT_IDS;
	const [buildingHat] = BUILDING_HAT_SLOT_IDS;
	const WORN = [hat(petHat, 7), hat(topPetHat, 8), hat(buildingHat, null)];
	const HATS = sampleLoadout({ 0: WORN, 1: WORN });
	const serialsOf = (data: LoadoutPresetsResponse, layer: number) =>
		slotsIn(data, layer).map((s) => s.item?.serial ?? null);
	const vars = {
		changes: [
			{
				body: { inventoryId: "7" },
				item: item("dueler", 7),
				serial: 7,
				slot: hat(buildingHat, null),
			},
		],
		preset: 0,
	};

	test("a copy leaves its other hat slot, an equal hat stays", () => {
		const data = showSlots(HATS, vars);
		expect(serialsOf(data, 0)).toEqual([null, 8, 7]);
		expect(serialsOf(data, 1)).toEqual([7, 8, null]);
	});

	test("the answer names the slot it left", () => {
		const answer = { ...hat(buildingHat, 7), movedFrom: petHat };
		const data = showAnswers(HATS, vars, [answer]);
		expect(serialsOf(data, 0)).toEqual([null, 8, 7]);
	});

	test("a copy whose serial is not known empties nothing", () => {
		const data = showSlots(HATS, {
			...vars,
			changes: [
				{
					body: { inventoryId: "7" },
					item: item("dueler"),
					slot: hat(buildingHat, null),
				},
			],
		});
		expect(serialsOf(data, 0)).toEqual([7, 8, null]);
	});

	test("an item of another slot may stay in both", () => {
		const emote = (id: number, serial: number | null): LoadoutSlotView => ({
			...slot(id, null),
			item: serial ? item("dance", serial) : null,
		});
		const data = showSlots(
			sampleLoadout({ 0: [emote(1, 7), emote(2, null)] }),
			{
				changes: [
					{
						body: { inventoryId: "7" },
						item: item("dance", 7),
						serial: 7,
						slot: emote(2, null),
					},
				],
				preset: 0,
			}
		);
		expect(serialsOf(data, 0)).toEqual([7, 7]);
	});
});

test("a server gets its own preset and loses it again (#169)", () => {
	const one = showServerPreset(LOADOUT, { preset: 2, serverId: "a" });
	const two = showServerPreset(one, { preset: 0, serverId: "b" });
	expect(two.serverPresets).toEqual({ a: 2, b: 0 });
	expect(two.activePreset).toBe(LOADOUT.activePreset);
	expect(
		showServerPreset(two, { preset: null, serverId: "a" }).serverPresets
	).toEqual({ b: 0 });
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
			presets: [],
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
