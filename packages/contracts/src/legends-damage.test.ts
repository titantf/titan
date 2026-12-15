import { describe, expect, test } from "bun:test";

import {
	frontLegend,
	LEGEND_CLASSES,
	LEGEND_DAMAGE_RULES,
	LEGEND_WEAK_POINT_BASE,
	LEGEND_WEAK_POINTS,
	legendDamageFor,
	nextLegend,
} from "./legends-hunt";

describe("legendDamageFor", () => {
	test("counts pay the table per occurrence", () => {
		expect(legendDamageFor("kill", 4, "soldier")).toBe(100);
		expect(legendDamageFor("finish_contract", 1, null)).toBe(1000);
	});

	test("amounts pay per unit and round down", () => {
		expect(legendDamageFor("heal", 199, "soldier")).toBe(9);
		expect(legendDamageFor("boss_damage", 150, "soldier")).toBe(150);
	});

	test("the weak point doubles a table line", () => {
		expect(legendDamageFor("destroy_building", 2, "engineer")).toBe(200);
		expect(legendDamageFor("destroy_building", 2, "soldier")).toBe(100);
	});

	test("a weak point outside the table pays its base, doubled", () => {
		expect(legendDamageFor("deflect", 3, "soldier")).toBe(150);
		expect(legendDamageFor("headshot_damage", 400, "heavy")).toBe(40);
		expect(legendDamageFor("deflect", 3, "heavy")).toBe(0);
	});

	test("nothing for unknown codes, no class or bad amounts", () => {
		expect(legendDamageFor("rocket_jump", 10, "soldier")).toBe(0);
		expect(legendDamageFor("deflect", 3, null)).toBe(0);
		expect(legendDamageFor("kill", 0, "soldier")).toBe(0);
		expect(legendDamageFor("kill", -5, "soldier")).toBe(0);
		expect(legendDamageFor("kill", Number.NaN, "soldier")).toBe(0);
	});

	test("every class has a weak point that deals damage", () => {
		for (const className of LEGEND_CLASSES) {
			const { code } = LEGEND_WEAK_POINTS[className];
			const inTable = LEGEND_DAMAGE_RULES.some((r) => r.code === code);
			expect(inTable || code in LEGEND_WEAK_POINT_BASE).toBe(true);
			expect(legendDamageFor(code, 100, className)).toBeGreaterThan(0);
		}
	});

	test("table lines are unique and positive", () => {
		const codes = LEGEND_DAMAGE_RULES.map((r) => r.code);
		expect(new Set(codes).size).toBe(codes.length);
		for (const rule of LEGEND_DAMAGE_RULES) {
			expect(rule.damage).toBeGreaterThan(0);
			expect(rule.per).toBeGreaterThan(0);
		}
	});
});

describe("frontLegend and nextLegend", () => {
	const roster = [
		{ slot: 3, status: "awake" as const },
		{ slot: 1, status: "beaten" as const },
		{ slot: 2, status: "awake" as const },
		{ slot: 5, status: "asleep" as const },
		{ slot: 4, status: "asleep" as const },
	];

	test("the front is the awake legend with the lowest slot", () => {
		expect(frontLegend(roster)?.slot).toBe(2);
	});

	test("the next is the asleep legend with the lowest slot", () => {
		expect(nextLegend(roster)?.slot).toBe(4);
	});

	test("null when none fits", () => {
		const done = [{ slot: 1, status: "beaten" as const }];
		expect(frontLegend(done)).toBeNull();
		expect(nextLegend(done)).toBeNull();
	});
});
