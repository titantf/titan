/// <reference types="bun" />
// One titan.tf item on many classes and presets (#7004): who has it, what it
// replaces, and that a preset with one set is only changed for all classes.
import { describe, expect, test } from "bun:test";
import { PET_SLOT_ID } from "@hype/contracts/pets";
import { loadoutLayer } from "@hype/contracts/preset-ids";
import { WEAPON_CLASSES } from "@hype/contracts/weapon-loadout";
import type { TfClass } from "@hype/tf-stage";

import type { ShownSlot } from "../loadout-changes";
import { sampleLoadout, samplePreset } from "../sample-loadout";
import type { ItemCopyDef, LoadoutSlotView } from "../types";
import {
	alsoOn,
	changing,
	copyBody,
	holding,
	slotIn,
	slotSteps,
} from "./slot-classes";

const TRAIL = 3;
/** Preset B has one set for all classes, A one for each. */
const B = 1;
const PRESETS = [samplePreset(0, { perClass: true }), samplePreset(B)];

const layer = (cls: TfClass, preset = 0) =>
	loadoutLayer(
		preset,
		WEAPON_CLASSES.find(({ id }) => id === cls)?.classType ?? 0
	);

const view = (
	name: string | null,
	{ serial, slot = TRAIL }: { serial?: number; slot?: number } = {}
): LoadoutSlotView => ({
	category: "Test",
	favourite: false,
	group: "Test",
	item: name
		? ({ itemId: name, name, quality: "Rare", serial } as ItemCopyDef)
		: null,
	label: `Slot ${slot}`,
	poolSize: null,
	random: name === null,
	rolled: null,
	slot,
});

const loadout = (layers: Record<number, LoadoutSlotView[]>) =>
	sampleLoadout(layers, { presets: PRESETS });

const pickOf = (data: ReturnType<typeof loadout>, at: number): ShownSlot => {
	const pick = slotIn(data, at, TRAIL);
	if (!pick) {
		throw new Error("no slot");
	}
	return pick;
};

describe("one item of titan.tf on other classes", () => {
	const data = loadout({
		[layer("heavy")]: [view("Fire", { serial: 2 })],
		[layer("medic")]: [view("Ice")],
		[layer("scout")]: [view("Fire", { serial: 1 })],
		[layer("spy")]: [view(null)],
		[B]: [view("Ice")],
	});
	const pick = pickOf(data, layer("scout"));
	const says = (classes: TfClass[], presets = [0]) =>
		slotSteps(data, pick, presets, classes).map(({ cls, out, state }) =>
			[cls, state, out].filter(Boolean).join(" ")
		);

	test("says what happens to each class", () => {
		expect(says(["heavy", "medic", "pyro", "scout", "spy"]).sort()).toEqual([
			"heavy look",
			"medic replaces Ice",
			"pyro free",
			"scout has",
			"spy replaces the random item",
		]);
	});

	test("shows the other classes that have it", () => {
		expect(alsoOn(data, layer("scout"), pick)).toEqual(["heavy"]);
		expect(alsoOn(data, B, pickOf(data, B))).toEqual([]);
	});

	test("leaves a preset with one set alone until every class is chosen", () => {
		expect(slotSteps(data, pick, [B], ["medic"])).toEqual([]);
		const steps = slotSteps(data, pick, [B]);
		expect(steps).toHaveLength(WEAPON_CLASSES.length);
		expect(steps.every(({ out }) => out === "Ice")).toBe(true);
	});

	test("asks the server for the classes that change", () => {
		const looks = changing(holding(slotSteps(data, pick, [0])));
		expect(
			copyBody(
				layer("scout"),
				pick,
				looks.map(({ cls }) => cls),
				[0, 0]
			)
		).toEqual({
			classes: [Math.floor(layer("heavy") / loadoutLayer(0, 1))],
			from: layer("scout"),
			presets: [0],
			slot: TRAIL,
		});
	});
});

test("the pick for all classes is on each class without its own", () => {
	const data = loadout({ 0: [view("Fire")], [layer("medic")]: [view("Ice")] });
	const pick = pickOf(data, layer("scout"));
	expect(pick.shared).toBe(true);
	expect(alsoOn(data, layer("scout"), pick)).toHaveLength(7);
	expect(changing(slotSteps(data, pick, [0]))).toHaveLength(1);
});

test("another pet of the same kind is another pet", () => {
	const pet = (serial: number) => view("Cat", { serial, slot: PET_SLOT_ID });
	const data = loadout({
		[layer("heavy")]: [pet(2)],
		[layer("scout")]: [pet(1)],
	});
	const pick = slotIn(data, layer("scout"), PET_SLOT_ID);
	expect(pick && alsoOn(data, layer("scout"), pick)).toEqual([]);
});
