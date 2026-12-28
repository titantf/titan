import { describe, expect, test } from "bun:test";

import type { ProfileActivity } from "@/components/social/types";
import {
	BLOCK,
	buildGraph,
	cellAt,
	cellLabel,
	cellSpot,
	hasXp,
	hoursLabel,
	levelOf,
	levelSteps,
	moveCell,
	playLabel,
	STEP,
	shadePaths,
	summaryLabel,
	TOP,
	WEEKS,
} from "./graph-model";

/** Tuesday 1 Dec 2026. */
const TO = "2026-12-01";
const activity = (days: ProfileActivity["days"], to = TO): ProfileActivity => ({
	days,
	from: "2025-11-26",
	to,
});
const day = (date: string, seconds: number, xp?: number) => ({
	date,
	seconds,
	sessions: 1,
	...(xp === undefined ? {} : { xp }),
});

describe("the grid", () => {
	test("53 weeks, Sunday on top, the last column ends today", () => {
		const { cells } = buildGraph(activity([]), "hours");
		const last = cells.at(-1);
		expect(last?.date).toBe(TO);
		// 1 Dec 2026 is a Tuesday: row 2 of the last column.
		expect(last?.day).toBe(2);
		expect(last?.week).toBe(WEEKS - 1);
		expect(cells[0]?.day).toBe(0);
		expect(cells[0]?.week).toBe(0);
		expect(cells).toHaveLength(52 * 7 + 3);
		expect(new Date(`${cells[0]?.date}T00:00:00Z`).getUTCDay()).toBe(0);
	});

	test("every day is drawn once, in the path of its shade", () => {
		const { cells } = buildGraph(
			activity([day("2026-11-30", 1800), day(TO, 20_000)]),
			"hours"
		);
		const paths = shadePaths(cells);
		const days = (path: string) => path.split("M").length - 1;
		expect(days(paths[0])).toBe(cells.length - 2);
		expect([paths[2], paths[3]]).toEqual(["", ""]);
		// The last column, rows 1 and 2, 2 px inside the 11 px block.
		const x = (WEEKS - 1) * STEP + 2;
		expect(paths[1]).toBe(`M${x} ${TOP + STEP + 2}h7v7h-7z`);
		expect(paths[4]).toBe(`M${x} ${TOP + 2 * STEP + 2}h7v7h-7z`);
	});

	test("a point is on the day drawn there, or on none", () => {
		const { cells } = buildGraph(activity([]), "hours");
		const at = (x: number, y: number) => cellAt(x, y, cells.length);
		for (const [index, cell] of cells.entries()) {
			const { x, y } = cellSpot(cell);
			expect(at(x + BLOCK / 2, y + BLOCK / 2)).toBe(index);
		}
		// Between two days, on the month names, and around the grid.
		expect(at(BLOCK + 1, TOP + 1)).toBeNull();
		expect(at(1, TOP + BLOCK + 1)).toBeNull();
		expect(at(1, TOP - 1)).toBeNull();
		expect(at(-1, TOP + 1)).toBeNull();
		expect(at(1, TOP + 7 * STEP + 1)).toBeNull();
		// The days after today, and a graph that is not laid out.
		expect(at((WEEKS - 1) * STEP + 1, TOP + 3 * STEP + 1)).toBeNull();
		expect(at(Number.NaN, Number.NaN)).toBeNull();
	});

	test("a week that ends on Saturday is a full last column", () => {
		const { cells } = buildGraph(activity([], "2026-12-05"), "hours");
		expect(cells).toHaveLength(WEEKS * 7);
		expect(cells.at(-1)?.day).toBe(6);
	});

	test("days from the API land on their cell, the rest are empty", () => {
		const graph = buildGraph(activity([day("2026-11-30", 5400)]), "hours");
		const cell = graph.cells.find((c) => c.date === "2026-11-30");
		expect(cell).toMatchObject({ day: 1, level: 2, seconds: 5400 });
		expect(graph.cells.filter((c) => c.level > 0)).toHaveLength(1);
		expect(graph.activeDays).toBe(1);
		expect(graph.total).toBe(5400);
	});

	test("month names sit over the first week of a month and never crowd", () => {
		const { months } = buildGraph(activity([]), "hours");
		expect(months.length).toBeGreaterThanOrEqual(11);
		expect(months.length).toBeLessThanOrEqual(13);
		// December has no Sunday yet on 1 Dec, so November is the last name.
		expect(months.at(-1)?.label).toBe("Nov");
		for (let i = 1; i < months.length; i += 1) {
			expect(
				(months[i]?.week ?? 0) - (months[i - 1]?.week ?? 0)
			).toBeGreaterThanOrEqual(3);
		}
	});
});

describe("shades", () => {
	test("hours use the same steps for every player", () => {
		const steps = levelSteps([], "hours");
		expect(levelOf(0, steps)).toBe(0);
		expect(levelOf(60, steps)).toBe(1);
		expect(levelOf(3600, steps)).toBe(2);
		expect(levelOf(7200, steps)).toBe(3);
		expect(levelOf(14_400, steps)).toBe(4);
		expect(levelOf(80_000, steps)).toBe(4);
	});

	test("XP is shaded against the player's own days", () => {
		const steps = levelSteps([0, 100, 200, 300, 400, 0], "xp");
		expect(levelOf(100, steps)).toBeLessThan(levelOf(400, steps));
		expect(levelOf(400, steps)).toBe(4);
		expect(levelOf(0, steps)).toBe(0);
	});

	test("the XP view exists only when a day carries XP", () => {
		expect(hasXp(activity([day("2026-11-30", 60)]))).toBe(false);
		expect(hasXp(activity([day("2026-11-30", 60, 0)]))).toBe(true);
	});
});

describe("streaks and the best day", () => {
	const days = [
		day("2026-11-20", 600),
		day("2026-11-21", 600),
		day("2026-11-22", 9000),
		day("2026-11-29", 600),
		day("2026-11-30", 600),
	];

	test("longest run, and a current run that may end yesterday", () => {
		const graph = buildGraph(activity(days), "hours");
		expect(graph.longestStreak).toBe(3);
		// Today (1 Dec) is still empty: the streak of 29 and 30 Nov counts.
		expect(graph.currentStreak).toBe(2);
		expect(graph.best?.date).toBe("2026-11-22");
	});

	test("each missed day takes one day off, down to 0 (#859)", () => {
		// 3 days, then 8 missed days before today: 0.
		const graph = buildGraph(activity(days.slice(0, 3)), "hours");
		expect(graph.currentStreak).toBe(0);
		// 10 days (20-29 Nov), a missed 30 Nov, today still empty: 9.
		const ten = Array.from({ length: 10 }, (_, i) =>
			day(`2026-11-${20 + i}`, 600)
		);
		expect(buildGraph(activity(ten), "hours").currentStreak).toBe(9);
		// Then played today: 10, the best stays 10.
		const back = buildGraph(activity([...ten, day(TO, 600)]), "hours");
		expect(back.currentStreak).toBe(10);
		expect(back.longestStreak).toBe(10);
	});

	test("nothing played is no streak and no best day", () => {
		const graph = buildGraph(activity([]), "hours");
		expect(graph).toMatchObject({
			activeDays: 0,
			best: null,
			currentStreak: 0,
			longestStreak: 0,
			total: 0,
		});
	});
});

describe("words", () => {
	test("play time", () => {
		expect(playLabel(0)).toBe("0 min");
		expect(playLabel(20)).toBe("1 min");
		expect(playLabel(2700)).toBe("45 min");
		expect(playLabel(7200)).toBe("2 h");
		expect(playLabel(12_000)).toBe("3 h 20 min");
		expect(hoursLabel(4_334_400)).toBe("1,204 h");
	});

	test("a picked day", () => {
		const graph = buildGraph(
			activity([
				{ date: "2026-11-14", seconds: 12_000, sessions: 4, xp: 5200 },
			]),
			"xp"
		);
		const cell = graph.cells.find((c) => c.date === "2026-11-14");
		const empty = graph.cells.find((c) => c.date === "2026-11-15");
		if (!(cell && empty)) {
			throw new Error("cells missing");
		}
		expect(cellLabel(cell, "hours")).toBe(
			"Sat, Nov 14, 2026: 3 h 20 min, 4 sessions"
		);
		expect(cellLabel(cell, "xp")).toBe(
			"Sat, Nov 14, 2026: 5,200 XP, 3 h 20 min played"
		);
		expect(cellLabel(empty, "hours")).toBe("Sun, Nov 15, 2026: no play");
		expect(cellLabel(empty, "xp")).toBe("Sun, Nov 15, 2026: no XP");
		// XP from an XP pack on a day without a game.
		const pack = { ...empty, xp: 250 };
		expect(cellLabel(pack, "xp")).toBe("Sun, Nov 15, 2026: 250 XP");
		expect(cellLabel(pack, "hours")).toBe("Sun, Nov 15, 2026: no play");
	});

	test("the year in one short total", () => {
		const year = activity([
			day("2026-11-20", 7200, 900),
			day("2026-11-21", 3600, 100),
			day("2026-11-22", 3600),
			day("2026-11-30", 3600, 4200),
		]);
		expect(summaryLabel(buildGraph(year, "hours"), "hours")).toBe(
			"5 h played in the last year"
		);
		expect(summaryLabel(buildGraph(year, "xp"), "xp")).toBe(
			"5,200 XP in the last year"
		);
		// Under an hour reads in minutes.
		expect(
			summaryLabel(
				buildGraph(activity([day("2026-11-30", 1500)]), "hours"),
				"hours"
			)
		).toBe("25 min played in the last year");
		expect(summaryLabel(buildGraph(activity([]), "hours"), "hours")).toBe(
			"No games played in the last year"
		);
	});

	test("arrow keys move by day and by week, and stop at the edges", () => {
		expect(moveCell(10, "ArrowUp", 100)).toBe(9);
		expect(moveCell(10, "ArrowDown", 100)).toBe(11);
		expect(moveCell(10, "ArrowLeft", 100)).toBe(3);
		expect(moveCell(10, "ArrowRight", 100)).toBe(17);
		expect(moveCell(3, "ArrowLeft", 100)).toBe(3);
		expect(moveCell(99, "ArrowDown", 100)).toBe(99);
	});
});
