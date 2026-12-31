import { describe, expect, test } from "bun:test";

import { DEFENCE } from "@hype/contracts/farm-defence-rules";

import { TICK_MS, ticksDue } from "./defence-loop";
import {
	fieldAt,
	goalsText,
	isTool,
	laneAt,
	raidText,
	tallyRobots,
	tileByKey,
	tileText,
	toolFits,
} from "./defence-text";

describe("the clock of a fight", () => {
	test("never plays more ticks than the time that went by", () => {
		expect(ticksDue(TICK_MS - 1)).toEqual({ ticks: 0, usedMs: 0 });
		expect(ticksDue(2.5 * TICK_MS)).toEqual({ ticks: 2, usedMs: 2 * TICK_MS });
	});

	test("a long gap is a pause: a few ticks, and all of it used up", () => {
		const { ticks, usedMs } = ticksDue(60_000);
		expect(ticks).toBeLessThanOrEqual(5);
		expect(usedMs).toBe(60_000);
	});
});

describe("places on the field", () => {
	test("tiles run from the barn to the right edge", () => {
		expect(fieldAt(0)).toBeCloseTo((0.6 / 8.6) * 100);
		expect(fieldAt(DEFENCE.tiles * DEFENCE.tile)).toBeCloseTo(100);
		expect(laneAt(0)).toBe(10);
		expect(laneAt(DEFENCE.lanes - 1)).toBe(90);
	});

	test("arrow keys stop at the edges", () => {
		const last = DEFENCE.lanes * DEFENCE.tiles - 1;
		expect(tileByKey(0, "ArrowLeft")).toBeNull();
		expect(tileByKey(0, "ArrowUp")).toBeNull();
		expect(tileByKey(0, "ArrowRight")).toBe(1);
		expect(tileByKey(0, "ArrowDown")).toBe(DEFENCE.tiles);
		expect(tileByKey(last, "ArrowRight")).toBeNull();
		expect(tileByKey(last, "ArrowDown")).toBeNull();
		expect(tileByKey(0, "Enter")).toBeNull();
	});
});

describe("what the page says", () => {
	test("only the tiles a tool works on light up", () => {
		const squash = { kind: "squash", level: 1 } as const;
		expect(toolFits("vine", undefined)).toBe("plant");
		expect(toolFits("vine", squash)).toBeNull();
		expect(toolFits("squash", squash)).toBe("plant");
		expect(toolFits("squash", { ...squash, level: 3 })).toBeNull();
		expect(toolFits("dig", squash)).toBe("dig");
		expect(toolFits("dig", undefined)).toBeNull();
	});

	test("a tile names its crop and what a click does", () => {
		const squash = { hp: 75, kind: "squash", level: 1, maxHp: 150 } as const;
		expect(tileText(0, 1, undefined, "vine")).toBe(
			"Lane 1, tile 2. Empty. Plant Sapper Vine."
		);
		expect(tileText(0, 1, squash, "squash")).toBe(
			"Lane 1, tile 2. Sentry Squash, level 1, 50% health. Raise its level for 100 scrap."
		);
		expect(tileText(0, 1, squash, "dig")).toContain("Dig it up for 50 scrap.");
	});

	test("goals: nothing without one, else what they paid", () => {
		const none = { cappedCents: 0, creditsCents: 0, reached: 0, seeds: [] };
		expect(goalsText({ goals: none })).toBeNull();
		expect(
			goalsText({
				goals: {
					cappedCents: 0,
					creditsCents: 300,
					reached: 2,
					seeds: ["squash"],
				},
			})
		).toBe("2 daily goals reached: $3.00 credits, 1 Sentry Squash seed.");
	});

	test("a raid run says what it did for its row", () => {
		const raid = { added: 6, goal: 30, held: false, row: 2, waves: 12 };
		expect(raidText({ raid: null, waves: 6 })).toBeNull();
		expect(raidText({ raid: null, raidMissed: true, waves: 6 })).toContain(
			"did not count for the raid"
		);
		expect(raidText({ raid, waves: 6 })).toBe(
			"Your run added 6 waves to row 2. It holds 12 of 30 now."
		);
		const held = { ...raid, held: true, waves: 31 };
		expect(raidText({ raid: held, waves: 6 })).toContain("collect your reward");
		expect(raidText({ raid: held, waves: 4 })).toContain("Hold 5 waves");
		expect(raidText({ raid: { ...held, added: 0 }, waves: 3 })).toBe(
			"Your best run today already holds as many waves. The row is safe."
		);
		expect(raidText({ raid: { ...raid, added: 0 }, waves: 3 })).toContain(
			"already holds as many"
		);
	});

	test("robots of a wave are counted by kind", () => {
		expect(
			tallyRobots([{ kind: "scout" }, { kind: "heavy" }, { kind: "scout" }])
		).toEqual([
			{ count: 1, kind: "heavy", name: "Heavy robot" },
			{ count: 2, kind: "scout", name: "Scout robot" },
		]);
	});

	test("a stored tool is only taken when it is one", () => {
		expect(isTool("dig")).toBe(true);
		expect(isTool("pepper")).toBe(false);
		expect(isTool(null)).toBe(false);
	});
});
