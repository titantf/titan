import { describe, expect, test } from "bun:test";

import { pastWeeks, weekResult } from "./past-weeks-model";
import { SAMPLE_COMMUNITY } from "./samples";
import type { RecentCommunityWeek } from "./types";

const week = (n: number): RecentCommunityWeek => ({
	challengeName: `Challenge ${n}`,
	completedAt: null,
	goal: 100,
	id: `week-${n}`,
	percent: 0,
	progress: 0,
	status: "active",
	week: n,
});

describe("pastWeeks", () => {
	const recent = [9, 8, 7, 6, 5, 4, 3, 2, 1].map(week);
	const { current } = SAMPLE_COMMUNITY;

	test("leaves out the week that runs and shows eight", () => {
		const running = current && { ...current, id: "week-9" };
		const past = pastWeeks({ current: running, recent });
		expect(past.map((w) => w.week)).toEqual([8, 7, 6, 5, 4, 3, 2, 1]);
	});

	test("no week runs: the newest eight", () => {
		const past = pastWeeks({ current: null, recent });
		expect(past).toHaveLength(8);
		expect(past[0]?.week).toBe(9);
	});
});

describe("weekResult", () => {
	test("a met goal", () => {
		expect(weekResult({ percent: 100, status: "completed" })).toEqual({
			reached: true,
			text: "Goal reached",
		});
	});

	test("a missed goal says how far it came, never 100%", () => {
		expect(weekResult({ percent: 62.8, status: "active" }).text).toBe(
			"Goal missed at 62%"
		);
		expect(weekResult({ percent: 100, status: "active" })).toEqual({
			reached: false,
			text: "Goal missed at 99%",
		});
	});
});
