// The chart window and the day filling: every day of the window is there,
// quiet days carry the balance on, and the line starts at the balance the
// first entry found.
import { describe, expect, test } from "bun:test";

import {
	CHART_DEFAULT_DAYS,
	CHART_MAX_DAYS,
	chartWindow,
	fillDays,
} from "./ledger-chart";

const DAY = 86_400_000;
const NOW = new Date("2026-12-12T15:30:00Z");
const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

describe("chartWindow", () => {
	test("the last 30 days by default, ending today", () => {
		const { first, last } = chartWindow({}, NOW);
		expect(last).toBe(day("2026-12-12"));
		expect((last - first) / DAY + 1).toBe(CHART_DEFAULT_DAYS);
	});

	test("follows the range, never past today or longer than a year", () => {
		const range = chartWindow(
			{
				from: new Date("2026-11-03T10:00:00Z"),
				to: new Date("2026-11-05T01:00:00Z"),
			},
			NOW
		);
		expect(range).toEqual({
			first: day("2026-11-03"),
			last: day("2026-11-05"),
		});
		const future = chartWindow({ to: new Date("2027-03-01T00:00:00Z") }, NOW);
		expect(future.last).toBe(day("2026-12-12"));
		const long = chartWindow({ from: new Date("2020-01-01T00:00:00Z") }, NOW);
		expect((long.last - long.first) / DAY + 1).toBe(CHART_MAX_DAYS);
	});

	test("counts days on the caller's clock", () => {
		// 17:30 UTC is already the 13th in Singapore, still the 12th in New York.
		const late = new Date("2026-12-12T17:30:00Z");
		const range = { from: new Date("2026-12-09T16:00:00Z") };
		expect(chartWindow(range, late, "Asia/Singapore")).toEqual({
			first: day("2026-12-10"),
			last: day("2026-12-13"),
		});
		expect(chartWindow(range, late, "America/New_York")).toEqual({
			first: day("2026-12-09"),
			last: day("2026-12-12"),
		});
	});
});

describe("fillDays", () => {
	test("quiet days keep the balance; before the first entry it is that entry's opening", () => {
		const days = fillDays(
			[
				{ close: 130, day: "2026-12-03", in: 40, open: 100, out: 10 },
				{ close: 80, day: "2026-12-05", in: 0, open: 130, out: 50 },
			],
			day("2026-12-02"),
			day("2026-12-06"),
			999
		);
		expect(days).toEqual([
			{ balance: 100, date: "2026-12-02", in: 0, out: 0 },
			{ balance: 130, date: "2026-12-03", in: 40, out: 10 },
			{ balance: 130, date: "2026-12-04", in: 0, out: 0 },
			{ balance: 80, date: "2026-12-05", in: 0, out: 50 },
			{ balance: 80, date: "2026-12-06", in: 0, out: 0 },
		]);
	});

	test("a window with no entries is flat at the idle balance", () => {
		const days = fillDays([], day("2026-12-01"), day("2026-12-03"), 42);
		expect(days.map((d) => d.balance)).toEqual([42, 42, 42]);
		expect(days.every((d) => d.in === 0 && d.out === 0)).toBe(true);
	});
});
