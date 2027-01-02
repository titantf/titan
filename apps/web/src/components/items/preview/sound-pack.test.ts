/// <reference types="bun" />

/** The "Sound pack" note of sound items (#315), from the game's voice table. */
import { describe, expect, test } from "bun:test";

import { soundPackSummary } from "./sound-pack";

describe("soundPackSummary", () => {
	test("a pack any class plays picks one sound at random", () => {
		expect(soundPackSummary("Medic Cry", "101")).toEqual({
			detail: "Plays one of them at random each time.",
			sounds: 2,
		});
	});

	test("a pack with lines per class counts every line", () => {
		expect(soundPackSummary("Medic Cry", "102")).toEqual({
			detail:
				"A different sound for each class, picked at random when a class has several.",
			sounds: 13,
		});
		// The Sniper's 2nd death cry never plays, so it does not count.
		expect(soundPackSummary("Death Cry", "1395")?.sounds).toBe(35);
	});

	test("a class the pack has no line for is named", () => {
		expect(soundPackSummary("Medic Cry", "752")).toEqual({
			detail: "A different sound for each class except Heavy.",
			sounds: 8,
		});
	});

	test("one sound, or no sound item, is no pack", () => {
		expect(soundPackSummary("Medic Cry", "12345")).toBeNull();
		expect(soundPackSummary("Hat", "102")).toBeNull();
		expect(soundPackSummary(null, null)).toBeNull();
	});
});
