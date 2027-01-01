/// <reference types="bun" />
// A date typed into the ledger's From and To: the filter waits for the whole
// year (#5857), and the day is one in the viewer's zone.
import { expect, test } from "bun:test";

import { dayTyped, toDayInput, toIso } from "./history-filters";

test("a year that is still being typed is no filter yet", () => {
	for (const year of ["0002", "0020", "0202"]) {
		expect(dayTyped(`${year}-12-31`, "start")).toBeNull();
	}
	expect(dayTyped("2026-12-31", "start")).toBe(toIso("2026-12-31", "start"));
	expect(dayTyped("2026-12-31", "end")).toBe(toIso("2026-12-31", "end"));
});

test("an emptied field clears its filter", () => {
	expect(dayTyped("", "start")).toBe("");
});

test.each([
	["Asia/Singapore", "2026-12-20T16:00:00.000Z", "2026-12-21T15:59:59.999Z"],
	["America/New_York", "2026-12-21T05:00:00.000Z", "2026-12-22T04:59:59.999Z"],
	["UTC", "2026-12-21T00:00:00.000Z", "2026-12-21T23:59:59.999Z"],
])("a day in %s runs from its midnight to the next", (zone, from, to) => {
	expect(toIso("2026-12-21", "start", zone)).toBe(from);
	expect(toIso("2026-12-21", "end", zone)).toBe(to);
	expect(toDayInput(from, zone)).toBe("2026-12-21");
	expect(toDayInput(to, zone)).toBe("2026-12-21");
});

test("a day whose clocks change is whole", () => {
	// New York, 23 hours long.
	expect(toIso("2026-03-08", "start", "America/New_York")).toBe(
		"2026-03-08T05:00:00.000Z"
	);
	expect(toIso("2026-03-08", "end", "America/New_York")).toBe(
		"2026-03-09T03:59:59.999Z"
	);
	// Santiago skips midnight: the day starts at 01:00.
	const start = toIso("2026-09-06", "start", "America/Santiago");
	expect(start).toBe("2026-09-06T04:00:00.000Z");
	expect(toDayInput(start, "America/Santiago")).toBe("2026-09-06");
});

test("a full time stays as it is, and a wrong day is no filter", () => {
	expect(toIso("2026-12-21T10:30:00.000Z", "start", "Asia/Singapore")).toBe(
		"2026-12-21T10:30:00.000Z"
	);
	expect(toIso("2026-02-31", "start", "Asia/Singapore")).toBe("");
	expect(toDayInput("", "Asia/Singapore")).toBe("");
});
