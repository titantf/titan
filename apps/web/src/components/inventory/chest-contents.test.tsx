/// <reference types="bun" />
// The weapons with random stats on a chest's odds page (#1838): the chance,
// the tiers with their real chance per opening, and the possible stats.
import { describe, expect, test } from "bun:test";
import type {
	ChestEggOdds,
	ChestRandomWeapon,
} from "@hype/contracts/chest-contents";
import { renderToStaticMarkup } from "react-dom/server";

import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import {
	ChestRule,
	EggOdds,
	goodStatsText,
	PaintedOdds,
	RandomWeaponOdds,
} from "./chest-contents";

const ODDS: ChestRandomWeapon = {
	badChancePct: 50,
	chancePct: 8,
	robots: ["Giant Soldier"],
	stats: [
		{
			good: true,
			key: "damage",
			special: false,
			text: "+5% to +20% damage bonus",
		},
		{ good: true, key: "mark", special: true, text: "Marks for death" },
		{ good: false, key: "badClip", special: false, text: "-10% clip size" },
	],
	tiers: [
		{ chancePct: 80, goodStats: { max: 2, min: 1 }, tier: "base" },
		{ chancePct: 18, goodStats: { max: 3, min: 2 }, tier: "mythic" },
		{ chancePct: 2, goodStats: { max: 4, min: 4 }, tier: "exotic" },
	],
	weapons: 130,
};

describe("ChestRule", () => {
	const rule = (fn: string, quality: string) =>
		renderToStaticMarkup(<ChestRule chest={{ function: fn, quality }} />);

	test("a chest gives one item, and a Golden Key rolls twice", () => {
		const html = rule("Chest", "Rare");
		expect(html).toContain("One item per chest");
		expect(html).toContain("A Golden Key rolls twice");
		expect(html).not.toContain("Chemistry Set");
	});

	test("a Time Capsule gives two and uses no Golden Key (#2421)", () => {
		const html = rule("Chest_TimeCapsule", "Rare");
		expect(html).toContain("Two items per capsule");
		expect(html).toContain("uses no Golden Key");
		expect(html).not.toContain("One item per chest");
	});

	test("only a Legendary chest names the bonus Chemistry Set (#2423)", () => {
		const html = rule("Chest", "Legendary");
		for (const odds of [
			"Holy 1 in 200",
			"Divine 1 in 1,000",
			"Grand 1 in 5,000",
			"Sacred 1 in 25K",
		]) {
			expect(html).toContain(odds);
		}
		expect(rule("Chest_Summer2017", "Legendary")).not.toContain(
			"Chemistry Set"
		);
	});
});

describe("PaintedOdds", () => {
	test("says what can come out painted, how often, and that the Shop has none", () => {
		const html = renderToStaticMarkup(<PaintedOdds chancePct={5} />);
		expect(html).toContain("name tag, title, trail or backbling");
		expect(html).toContain("5% chance");
		expect(html).toContain("The Shop never sells a painted item.");
	});
});

describe("EggOdds", () => {
	test("shows each egg with its chance, and which chests have none (#3609)", () => {
		const egg = {
			description: "",
			function: "PetEgg_common",
			image: null,
			itemId: "e1",
			name: "Common Pet Egg",
			price: 0,
			quality: "Common",
			type: "Pet Egg",
		} as unknown as ChestEggOdds["eggs"][number]["item"];
		const html = renderWithSwitches(
			<EggOdds
				odds={{
					chancePct: 0.5,
					eggs: [{ chancePct: 0.31, item: egg }],
					since: "2026-12-29T00:00:00.000Z",
				}}
			/>,
			null
		);
		expect(html).toContain("0.5% chance of a Pet Egg");
		expect(html).toContain("Common Pet Egg");
		expect(html).toContain("0.31%");
		expect(html).toContain("give no egg and keep their old chances.");
		expect(html).toContain("2026");
		// A long name takes a second line on a phone, it is not cut.
		expect(html).toContain("min-w-0 break-words");
	});
});

describe("RandomWeaponOdds", () => {
	test("shows the chance, the tiers and every stat", () => {
		const html = renderToStaticMarkup(<RandomWeaponOdds odds={ODDS} />);
		for (const text of [
			"8% chance of a weapon with random stats",
			"6.4%",
			"1.4%",
			"0.16%",
			"1 to 2 good stats",
			"4 good stats, one of them special",
			"+5% to +20% damage bonus",
			"Special, Exotic only",
			"Marks for death",
			"-10% clip size",
			"Any of 130 TF2 weapons",
			"An Exotic one turns you into that robot.",
			"Giant Soldier",
		]) {
			expect(html).toContain(text);
		}
	});

	test("counts good stats in words", () => {
		expect(goodStatsText({ max: 1, min: 1 })).toBe("1 good stat");
		expect(goodStatsText({ max: 3, min: 2 })).toBe("2 to 3 good stats");
	});
});
