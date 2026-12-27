import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { UNUSUAL_HAT_ROWS } from "@hype/contracts/unusual-hat-rows";

import { LOST_EFFECTS } from "@/components/commerce/plus-lost-effects";
import { effectRoom } from "./effect-room";

const UNIT = 0.0254;
const TEAM = / \((RED|BLU)\)$/;
const shapes = new Map(
	readFileSync(
		join(import.meta.dir, "../../../../../scripts/game/unusual-shapes-hat.txt"),
		"utf8"
	)
		.split("\n")
		.map((line) => line.split("|"))
		.map(([system, , high]) => [system, Number(high)] as const)
);

/** Each hat effect by its name, and how high the game's own data reaches. */
const byName = new Map(
	UNUSUAL_HAT_ROWS.map((row) => {
		const [, , system, name] = row.split("|");
		return [name, shapes.get(system ?? "") ?? 0] as const;
	})
);

describe("effectRoom", () => {
	test("holds every hat effect, in both team colours", () => {
		expect(byName.size).toBeGreaterThan(200);
		const cut = LOST_EFFECTS.filter(([id, name]) => {
			const high = byName.get(name.replace(TEAM, "")) ?? 0;
			return effectRoom(id) < high * UNIT;
		});
		expect(cut).toEqual([]);
	});

	test("a low effect keeps the figure large", () => {
		expect(effectRoom(99)).toBe(0.32);
		expect(effectRoom(9999)).toBe(0.32);
		expect(effectRoom(undefined)).toBe(0);
	});

	test("one that starts at the head bone needs less above the head", () => {
		expect(effectRoom(29)).toBeCloseTo(1.22);
		expect(effectRoom(29, true)).toBeCloseTo(0.99);
		expect(effectRoom(13, true)).toBe(0.32);
	});
});
