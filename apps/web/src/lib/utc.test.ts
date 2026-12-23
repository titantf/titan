import { describe, expect, test } from "bun:test";

import {
	formatUtcDate,
	formatUtcDateTime,
	formatUtcLong,
	fromUtcInputValue,
	fromViewerInput,
	startOfUtcDay,
	toUtcInputValue,
	toViewerInput,
} from "@/lib/utc";

describe("UTC formatting", () => {
	// 1 Dec 2026 07:59 in Singapore is still 30 Nov in UTC.
	const instant = "2026-12-01T07:59:00+08:00";

	test("prints the UTC calendar day, not the viewer's", () => {
		expect(formatUtcDate(instant)).toBe("30 Nov 2026");
	});

	test("prints 24 hour time with the UTC label", () => {
		expect(formatUtcDateTime(instant)).toBe("30 Nov 2026, 23:59 UTC");
		expect(formatUtcDateTime("2026-12-01T00:05:00Z")).toBe(
			"1 Dec 2026, 00:05 UTC"
		);
	});

	test("long form adds the weekday", () => {
		expect(formatUtcLong("2026-12-01T16:00:00Z")).toBe(
			"Tue 1 Dec 2026, 16:00 UTC"
		);
	});

	test("empty and invalid values print nothing", () => {
		for (const value of [null, undefined, "", "not a date"]) {
			expect(formatUtcDateTime(value)).toBe("");
			expect(formatUtcDate(value)).toBe("");
		}
	});
});

describe("UTC form inputs", () => {
	test("round trip keeps the instant", () => {
		const iso = "2026-12-24T16:30:00.000Z";
		expect(toUtcInputValue(iso)).toBe("2026-12-24T16:30");
		expect(fromUtcInputValue("2026-12-24T16:30")).toBe(iso);
	});

	test("an offset instant is shown on the UTC clock", () => {
		expect(toUtcInputValue("2026-12-25T00:30:00+08:00")).toBe(
			"2026-12-24T16:30"
		);
	});

	test("refuses impossible and malformed input", () => {
		expect(fromUtcInputValue("2026-02-31T10:00")).toBeNull();
		expect(fromUtcInputValue("24/12/2026 16:30")).toBeNull();
		expect(fromUtcInputValue("")).toBeNull();
		expect(toUtcInputValue(null)).toBe("");
	});
});

describe("form inputs on the viewer's clock (#1476)", () => {
	const iso = "2026-12-24T16:30:00.000Z";

	test("shows and reads the wall time of the zone", () => {
		expect(toViewerInput(iso, "Asia/Singapore")).toBe("2026-12-25T00:30");
		expect(fromViewerInput("2026-12-25T00:30", "Asia/Singapore")).toBe(iso);
		expect(toViewerInput(iso, "America/New_York")).toBe("2026-12-24T11:30");
		expect(fromViewerInput("2026-12-24T11:30", "America/New_York")).toBe(iso);
	});

	test("summer time uses the offset of that day", () => {
		expect(fromViewerInput("2026-07-01T12:00", "America/New_York")).toBe(
			"2026-07-01T16:00:00.000Z"
		);
		// Clocks went back at 06:00 UTC that day.
		expect(fromViewerInput("2026-11-01T03:00", "America/New_York")).toBe(
			"2026-11-01T08:00:00.000Z"
		);
	});

	test("refuses impossible and malformed input", () => {
		expect(fromViewerInput("2026-02-31T10:00", "Asia/Singapore")).toBeNull();
		expect(fromViewerInput("", "Asia/Singapore")).toBeNull();
		expect(toViewerInput(null, "Asia/Singapore")).toBe("");
	});
});

test("startOfUtcDay", () => {
	expect(startOfUtcDay("2026-12-01T07:59:00+08:00").toISOString()).toBe(
		"2026-11-30T00:00:00.000Z"
	);
});
