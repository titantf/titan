/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	calendarDay,
	type DateKind,
	dateProblem,
	dateText,
	pickedDay,
	readDateText,
} from "./date-text";

describe("dateText", () => {
	test("shows a value as people read it", () => {
		expect(dateText("2026-12-01", "date")).toBe("1 Dec 2026");
		expect(dateText("2026-12-01T09:05", "datetime")).toBe("1 Dec 2026, 09:05");
		expect(dateText("2026-12-01T09:05:30", "datetime")).toBe(
			"1 Dec 2026, 09:05"
		);
		expect(dateText("2026-12", "month")).toBe("Dec 2026");
		expect(dateText("18:30", "time")).toBe("18:30");
	});

	test("shows nothing for no value", () => {
		for (const kind of ["date", "datetime", "month", "time"] as const) {
			expect(dateText("", kind)).toBe("");
			expect(dateText("soon", kind)).toBe("");
		}
		expect(dateText("2026-13-01", "date")).toBe("");
	});
});

describe("readDateText", () => {
	const reads = (kind: DateKind, typed: string, value: string | null) =>
		expect([typed, readDateText(typed, kind)]).toEqual([typed, value]);

	test("what the field shows reads back as the same value", () => {
		for (const [kind, value] of [
			["date", "2028-02-29"],
			["datetime", "2026-12-31T00:00"],
			["month", "2026-09"],
			["time", "07:05"],
		] as const) {
			reads(kind, dateText(value, kind), value);
			reads(kind, value, value);
		}
	});

	test("takes a day in the ways people write it", () => {
		for (const typed of [
			"1 dec 2026",
			"1 December 2026",
			"1st Dec, 2026",
			"Dec 1, 2026",
			"1-Dec-2026",
			"2026/12/1",
			"1.12.2026",
			"1/12/2026",
			" 01-12-2026 ",
		]) {
			reads("date", typed, "2026-12-01");
		}
		reads("date", "3 Sept 2026", "2026-09-03");
	});

	test("numbers with slashes follow the browser's order", () => {
		const read = (typed: string) =>
			readDateText(typed, "date", { monthFirst: true });
		expect(read("12/1/2026")).toBe("2026-12-01");
		expect(read("13/1/2026")).toBe("2026-01-13");
		expect(read("1.12.2026")).toBe("2026-12-01");
		expect(readDateText("1/13/2026", "date")).toBe("2026-01-13");
	});

	test("a day that does not exist, or is half typed, is none", () => {
		for (const typed of [
			"",
			"1",
			"1 Dec",
			"1 Dec 202",
			"31 Feb 2026",
			"29 Feb 2027",
			"32/13/2026",
			"1 Foo 2026",
			"1 De 2026",
			"0 Dec 2026",
			"tomorrow",
		]) {
			reads("date", typed, null);
		}
	});

	test("takes a date with a time", () => {
		for (const typed of [
			"1 Dec 2026, 18:30",
			"1 Dec 2026 18:30",
			"Dec 1, 2026 6:30 pm",
			"2026-12-01T18:30",
			"2026-12-01 18:30:00",
			"1/12/2026 18:30",
		]) {
			reads("datetime", typed, "2026-12-01T18:30");
		}
		reads("datetime", "1 Dec 2026, 24:00", null);
		reads("datetime", "1 Dec 2026, 18:", null);
	});

	test("a date without a time waits for it until the typing is done", () => {
		reads("datetime", "1 Dec 2026", null);
		expect(readDateText("1 Dec 2026", "datetime", { loose: true })).toBe(
			"2026-12-01T00:00"
		);
		expect(
			readDateText("1 Dec 2026", "datetime", { loose: true, time: "18:30" })
		).toBe("2026-12-01T18:30");
		expect(readDateText("1 Dec 2026 9pm", "datetime", { loose: true })).toBe(
			"2026-12-01T21:00"
		);
	});

	test("takes a time, and a short one when the typing is done", () => {
		reads("time", "9:30", "09:30");
		reads("time", "9:30 PM", "21:30");
		reads("time", "12:05 am", "00:05");
		reads("time", "13:00 pm", null);
		reads("time", "9", null);
		const done = (typed: string) =>
			readDateText(typed, "time", { loose: true });
		expect(done("9")).toBe("09:00");
		expect(done("18")).toBe("18:00");
		expect(done("930")).toBe("09:30");
		expect(done("1830")).toBe("18:30");
		expect(done("9 pm")).toBe("21:00");
		expect(done("2500")).toBeNull();
	});

	test("takes a month", () => {
		reads("month", "dec 2026", "2026-12");
		reads("month", "12/2026", "2026-12");
		reads("month", "2026-7", "2026-07");
		reads("month", "13/2026", null);
		reads("month", "2026", null);
	});
});

describe("dateProblem", () => {
	test("says what to type, and where the range ends", () => {
		const at = { bad: false, kind: "date", value: "2026-12-10" } as const;
		expect(dateProblem(at)).toBe("");
		expect(dateProblem({ ...at, bad: true })).toContain("31 Dec 2026");
		expect(dateProblem({ ...at, min: "2026-12-11" })).toBe(
			"The earliest is 11 Dec 2026."
		);
		expect(dateProblem({ ...at, max: "2026-12-09" })).toBe(
			"The latest is 9 Dec 2026."
		);
		expect(dateProblem({ ...at, max: "2026-12-10", min: "2026-12-10" })).toBe(
			""
		);
		expect(dateProblem({ ...at, min: "2026-12-11", value: "" })).toBe("");
	});
});

describe("the calendar", () => {
	test("a day goes to the calendar and back unchanged", () => {
		for (const day of ["2026-03-29", "2026-10-25", "2028-02-29"]) {
			const shown = calendarDay(`${day}T23:59`);
			expect(shown && pickedDay(shown)).toBe(day);
		}
		expect(calendarDay("")).toBeUndefined();
		expect(calendarDay(undefined)).toBeUndefined();
	});
});
