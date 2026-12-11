/// <reference types="bun" />
// The advent scene's layout: 25 doors numbered once each, the same on every
// run of a seed (server and browser must agree), inside the scene, and never
// on top of each other.
import { describe, expect, test } from "bun:test";

import { seededRandom } from "../shared/season";
import { buildScene, SCENE } from "./layout";

const overlaps = (
	a: { h: number; w: number; x: number; y: number },
	b: { h: number; w: number; x: number; y: number }
) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe("seededRandom", () => {
	test("the same seed gives the same numbers, all inside (0, 1)", () => {
		const a = seededRandom(2026);
		const b = seededRandom(2026);
		const values = Array.from({ length: 200 }, () => a());
		expect(Array.from({ length: 200 }, () => b())).toEqual(values);
		expect(values.every((v) => v > 0 && v < 1)).toBe(true);
		expect(new Set(values).size).toBeGreaterThan(190);
	});

	test("another seed gives other numbers", () => {
		expect(seededRandom(2027)()).not.toBe(seededRandom(2026)());
	});
});

describe("buildScene", () => {
	for (const year of [2026, 2027, 2028, 2031]) {
		test(`${year}: doors 1 to 25, once each, in day order`, () => {
			const { doors } = buildScene(year);
			expect(doors.map((d) => d.day)).toEqual(
				Array.from({ length: 25 }, (_, i) => i + 1)
			);
		});

		test(`${year}: every door is inside the scene and none overlap`, () => {
			const { doors } = buildScene(year);
			for (const door of doors) {
				expect(door.box.x).toBeGreaterThanOrEqual(0);
				expect(door.box.x + door.box.w).toBeLessThanOrEqual(SCENE.width);
				expect(door.box.y).toBeGreaterThan(0);
				expect(door.box.y + door.box.h).toBeLessThanOrEqual(SCENE.ground);
			}
			for (const [i, a] of doors.entries()) {
				for (const b of doors.slice(i + 1)) {
					expect(overlaps(a.box, b.box)).toBe(false);
				}
			}
		});

		test(`${year}: an opening is a calendar door or a plain window, never both`, () => {
			const { buildings, doors } = buildScene(year);
			const plain = buildings.flatMap((b) => b.decor);
			for (const door of doors) {
				expect(plain.some((p) => p.x === door.x && p.y === door.y)).toBe(false);
			}
		});
	}

	test("the same year lays out the same scene", () => {
		expect(buildScene(2026)).toEqual(buildScene(2026));
		expect(JSON.stringify(buildScene(2026))).toBe(
			JSON.stringify(buildScene(2026))
		);
	});

	test("door 25 is the tower's gate and door 24 the shop's door", () => {
		const { buildings, doors } = buildScene(2026);
		const kindOf = (day: number) => {
			const door = doors.find((d) => d.day === day);
			return [door?.kind, buildings.find((b) => b.id === door?.building)?.kind];
		};
		expect(kindOf(25)).toEqual(["gate", "tower"]);
		expect(kindOf(24)).toEqual(["door", "shop"]);
	});

	test("the numbers are scattered, not in a row", () => {
		const { doors } = buildScene(2026);
		const byPlace = [...doors]
			.sort((a, b) => a.box.x - b.box.x || a.box.y - b.box.y)
			.map((d) => d.day);
		expect(byPlace).not.toEqual(doors.map((d) => d.day));
		expect(new Set(doors.map((d) => d.building)).size).toBeGreaterThanOrEqual(
			6
		);
	});
});
