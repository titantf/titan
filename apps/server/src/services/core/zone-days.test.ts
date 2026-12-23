// Days on the viewer's clock (#1476): which day an instant falls on, when that
// day begins, also around a change of the clocks, and that a bad zone is UTC.
import { describe, expect, test } from "bun:test";

import { chartZone, DAY_MS, dayIn, dayKey, dayStart } from "./zone-days";

const at = (iso: string) => Date.parse(iso);
const keyIn = (iso: string, zone: string) => dayKey(dayIn(at(iso), zone));
const startOf = (day: string, zone: string) =>
	new Date(dayStart(at(`${day}T00:00:00Z`), zone)).toISOString();

describe("chartZone", () => {
	test("keeps a real zone; anything else is UTC", () => {
		expect(chartZone("Asia/Singapore")).toBe("Asia/Singapore");
		expect(chartZone("asia/singapore")).toBe("Asia/Singapore");
		expect(chartZone()).toBe("UTC");
		expect(chartZone("")).toBe("UTC");
		expect(chartZone("Mars/Olympus")).toBe("UTC");
	});
});

describe("dayIn", () => {
	test("the date the viewer's clock shows", () => {
		expect(keyIn("2026-12-01T17:00:00Z", "UTC")).toBe("2026-12-01");
		expect(keyIn("2026-12-01T17:00:00Z", "Asia/Singapore")).toBe("2026-12-02");
		expect(keyIn("2026-12-01T03:00:00Z", "America/New_York")).toBe(
			"2026-11-30"
		);
	});
});

describe("dayStart", () => {
	test("midnight in the zone, as an instant", () => {
		expect(startOf("2026-12-02", "UTC")).toBe("2026-12-02T00:00:00.000Z");
		expect(startOf("2026-12-02", "Asia/Singapore")).toBe(
			"2026-12-01T16:00:00.000Z"
		);
		expect(startOf("2026-12-02", "Asia/Kolkata")).toBe(
			"2026-12-01T18:30:00.000Z"
		);
	});

	test("days of 23 and 25 hours when clocks change", () => {
		const hours = (day: string) => {
			const first = at(`${day}T00:00:00Z`);
			const zone = "America/New_York";
			return (dayStart(first + DAY_MS, zone) - dayStart(first, zone)) / 3.6e6;
		};
		expect(hours("2026-03-08")).toBe(23);
		expect(hours("2026-03-09")).toBe(24);
		expect(hours("2026-11-01")).toBe(25);
	});

	test("a day whose midnight does not exist begins at 01:00", () => {
		const zone = "America/Havana";
		const start = dayStart(at("2026-03-08T00:00:00Z"), zone);
		expect(dayKey(dayIn(start, zone))).toBe("2026-03-08");
		expect(dayKey(dayIn(start - 1, zone))).toBe("2026-03-07");
	});
});
