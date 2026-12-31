/// <reference types="bun" />
import { expect, test } from "bun:test";

import { weaponWays } from "./weapon-ways";
import { chanceText, noDropText, tierCells, wavesText } from "./weapon-words";

test("a small chance never reads as 0%", () => {
	expect(chanceText(12.54)).toBe("12.5%");
	expect(chanceText(100)).toBe("100%");
	expect(chanceText(0.336)).toBe("0.34%");
	expect(chanceText(0.002_14)).toBe("0.0021%");
	expect(chanceText(0.000_000_31)).toBe("0.00000031%");
});

test("tiers stand in one order, a dash for one it never has", () => {
	expect(
		tierCells([
			{ chancePct: 5, tier: "exotic" },
			{ chancePct: 95, tier: "base" },
		])
	).toEqual(["95%", "-", "5%"]);
});

test("one wave or more", () => {
	expect(wavesText("3")).toBe("Wave 3");
	expect(wavesText("1-3, 5")).toBe("Waves 1-3, 5");
});

test("says why a robot never drops it", () => {
	expect(noDropText({ noDrop: null, use: "main" })).toBeNull();
	expect(noDropText({ noDrop: "buster", use: "main" })).toContain("Busters");
	expect(noDropText({ noDrop: "use", use: "later" })).toContain("later");
	expect(noDropText({ noDrop: "use", use: "beside" })).toContain("another");
});

test("every way has its chance", () => {
	const ways = weaponWays({
		chests: [
			{
				chancePct: 0.05,
				href: "/items/rare-chest",
				name: "Rare Chest",
				picture: null,
				quality: "Rare",
				tiers: [],
			},
		],
		find: { chancePct: 0.004, everySeconds: 600, perDay: 5, tiers: [] },
		mvm: [{ chancePct: 2, giantChancePct: 10, mode: "normal", tiers: [] }],
	});
	expect(ways.map(({ detail }) => detail)).toEqual([
		"0.004% chance each roll, one roll every 10 minutes of active play, up to 5 weapons a day",
		"0.05% chance",
		"2% chance from a robot, 10% from a giant one",
	]);
});

test("chests that are all called Chest are told apart by their rarity", () => {
	const chest = (name: string, quality: string) => ({
		chancePct: 0.05,
		href: `/items/${quality}`,
		name,
		picture: null,
		quality,
		tiers: [],
	});
	const ways = weaponWays({
		chests: [
			chest("Chest", "Common"),
			chest("Chest", "Legendary"),
			chest("Sturdy Chest", "Rare"),
		],
		find: null,
		mvm: [],
	});
	expect(ways.map(({ label }) => label)).toEqual([
		"Common Chest",
		"Legendary Chest",
		"Sturdy Chest",
	]);
});

test("no way when there is none", () => {
	expect(weaponWays({ chests: [], find: null, mvm: [] })).toEqual([]);
});
