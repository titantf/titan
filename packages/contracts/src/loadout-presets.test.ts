// The rules of the loadout presets (#2024): layers, names and `!preset <text>`.
import { describe, expect, test } from "bun:test";

import {
	checkPresetName,
	classOfLayer,
	findPreset,
	LAYER_MAX,
	layersOf,
	loadoutLayer,
	PRESET_ID_MAX,
	presetLetter,
	presetOfLayer,
} from "./loadout-presets";

test("a layer is one preset and one class, and no two are the same", () => {
	const layers = [0, 7, 8, PRESET_ID_MAX].flatMap(layersOf);
	expect(new Set(layers).size).toBe(40);
	expect(layersOf(8)[0]).toBe(8);
	const medic = loadoutLayer(8, 7);
	expect([presetOfLayer(medic), classOfLayer(medic)]).toEqual([8, 7]);
	expect(loadoutLayer(PRESET_ID_MAX, 9)).toBe(LAYER_MAX);
});

test("a preset without a name shows its letter, then a number", () => {
	expect([0, 7, 8, 25, 26].map(presetLetter)).toEqual([
		"A",
		"H",
		"I",
		"Z",
		"Preset 27",
	]);
});

describe("names", () => {
	test("spaces are tidied and signs of other languages are fine", () => {
		expect(checkPresetName("  My   Medic ")).toEqual({
			name: "My Medic",
			ok: true,
		});
		expect(checkPresetName("Żółw 亀")).toMatchObject({ ok: true });
	});

	test("empty, long and unsafe names are refused", () => {
		for (const raw of ["", "   ", "x".repeat(33), 'a"b', "a\nb", "a{b"]) {
			expect(checkPresetName(raw)).toEqual({ ok: false, reason: "invalid" });
		}
	});

	test("a short name of wide signs can be too long for the game (#6468)", () => {
		expect(checkPresetName("亀".repeat(32))).toEqual({
			ok: false,
			reason: "long",
		});
	});
});

describe("findPreset", () => {
	const presets = [
		{ id: 3, name: "Medic" },
		{ id: 0, name: null },
		{ id: 8, name: "Mini boss" },
		{ id: 1, name: "D" },
	];
	const found = (text: string) => findPreset(presets, text)?.id ?? null;

	test("takes a name without capitals before a letter", () => {
		expect(found("MEDIC")).toBe(3);
		// "D" is the name of one and the letter of another.
		expect(found("d")).toBe(1);
		expect(found("a")).toBe(0);
	});

	test("takes the letter of a renamed preset, a start and a place", () => {
		expect(found("i")).toBe(8);
		expect(found("mini")).toBe(8);
		expect(found("m")).toBeNull();
		expect(found("2")).toBe(0);
		expect(found("5")).toBeNull();
		expect(found(" ")).toBeNull();
	});
});
