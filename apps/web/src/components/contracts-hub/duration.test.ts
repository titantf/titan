import { describe, expect, test } from "bun:test";

import {
	DAY,
	formatAbout,
	formatSpan,
	HOUR,
	MINUTE,
	SECOND,
	shareLeft,
	tickFor,
} from "./duration";

describe("formatSpan", () => {
	test("keeps the two largest units and cuts down", () => {
		expect(formatSpan(DAY + 4 * HOUR + 59 * MINUTE)).toBe("1 d 4 h");
		expect(formatSpan(5 * HOUR + 12 * MINUTE + 40 * SECOND)).toBe("5 h 12 min");
		expect(formatSpan(42 * MINUTE + 59 * SECOND)).toBe("42 min");
		expect(formatSpan(9 * MINUTE + 30 * SECOND)).toBe("9 min 30 s");
		expect(formatSpan(45 * SECOND + 999)).toBe("45 s");
	});

	test("never rounds a deadline up", () => {
		// The old label read "in 2 days" here.
		expect(formatSpan(2 * DAY - SECOND)).toBe("1 d 23 h");
		expect(formatSpan(HOUR - SECOND)).toBe("59 min");
	});

	test("drops a zero second unit", () => {
		expect(formatSpan(3 * DAY)).toBe("3 d");
		expect(formatSpan(2 * HOUR)).toBe("2 h");
		expect(formatSpan(MINUTE)).toBe("1 min");
	});

	test("years for the long class contracts", () => {
		expect(formatSpan(10 * 365 * DAY - 65 * DAY)).toBe("9 y 300 d");
	});

	test("zero and the past are 0 s", () => {
		expect(formatSpan(0)).toBe("0 s");
		expect(formatSpan(-5 * MINUTE)).toBe("0 s");
	});
});

describe("formatAbout", () => {
	test("is coarse and never under 5 minutes", () => {
		expect(formatAbout(20)).toBe("about 5 min");
		expect(formatAbout(38 * 60)).toBe("about 40 min");
		expect(formatAbout(3.4 * 3600)).toBe("about 3 h");
		expect(formatAbout(36 * 3600)).toBe("about 2 days");
		expect(formatAbout(86_400 * 1.4)).toBe("about 34 h");
		expect(formatAbout(90 * 86_400)).toBe("about 3 months");
		expect(formatAbout(9.6 * 365 * 86_400)).toBe("about 10 years");
	});
});

describe("tickFor", () => {
	test("every second in the last ten minutes, else every ten", () => {
		expect(tickFor(9 * MINUTE)).toBe(SECOND);
		expect(tickFor(2 * HOUR)).toBe(10 * SECOND);
	});
});

describe("shareLeft", () => {
	test("is the share of the time limit still to run", () => {
		expect(shareLeft(0, 100, 25)).toBe(0.75);
		expect(shareLeft(0, 100, 250)).toBe(0);
		expect(shareLeft(0, 100, -10)).toBe(1);
	});

	test("without a start it is all or nothing", () => {
		expect(shareLeft(null, 100, 10)).toBe(1);
		expect(shareLeft(null, 100, 100)).toBe(0);
	});
});
