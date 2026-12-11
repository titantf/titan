/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	formatCountdown,
	formatCredits,
	formatMinuteOfDay,
	htmlToText,
	inQuietWindow,
	parseDollars,
	plural,
	progressRatio,
	stepMinuteOfDay,
	timeAgo,
} from "./format";

describe("money", () => {
	test("formatCredits renders cents as dollars", () => {
		expect(formatCredits(123_456)).toBe("$1,234.56");
		expect(formatCredits(5)).toBe("$0.05");
	});

	test("parseDollars accepts typed amounts", () => {
		expect(parseDollars("12.5")).toBe(1250);
		expect(parseDollars(" $1,000.05 ")).toBe(100_005);
		expect(parseDollars("0.01")).toBe(1);
		expect(parseDollars("0")).toBeNull();
		expect(parseDollars("1.234")).toBeNull();
		expect(parseDollars("-3")).toBeNull();
		expect(parseDollars("abc")).toBeNull();
	});
});

describe("quiet hours", () => {
	test("formatMinuteOfDay", () => {
		expect(formatMinuteOfDay(0)).toBe("00:00");
		expect(formatMinuteOfDay(1350)).toBe("22:30");
		expect(formatMinuteOfDay(1440)).toBe("00:00");
		expect(formatMinuteOfDay(-30)).toBe("23:30");
	});

	test("stepMinuteOfDay wraps past midnight", () => {
		expect(stepMinuteOfDay(1410, 30)).toBe(0);
		expect(stepMinuteOfDay(0, -30)).toBe(1410);
	});

	test("inQuietWindow handles windows that wrap midnight", () => {
		expect(inQuietWindow(23 * 60, 22 * 60, 7 * 60)).toBe(true);
		expect(inQuietWindow(6 * 60, 22 * 60, 7 * 60)).toBe(true);
		expect(inQuietWindow(12 * 60, 22 * 60, 7 * 60)).toBe(false);
		expect(inQuietWindow(13 * 60, 12 * 60, 14 * 60)).toBe(true);
		expect(inQuietWindow(14 * 60, 12 * 60, 14 * 60)).toBe(false);
		expect(inQuietWindow(5, 5, 5)).toBe(false);
	});
});

describe("time", () => {
	const now = Date.UTC(2026, 9, 23, 12, 0, 0);
	test("formatCountdown", () => {
		expect(formatCountdown(now + 2 * 86_400_000 + 3 * 3_600_000, now)).toBe(
			"2d 3h"
		);
		expect(formatCountdown(now + 86_400_000, now)).toBe("1d");
		expect(formatCountdown(now + 90 * 60_000, now)).toBe("1h 30m");
		expect(formatCountdown(now + 45 * 60_000, now)).toBe("45m");
		expect(formatCountdown(now + 30_000, now)).toBe("30s");
		expect(formatCountdown(now - 1000, now)).toBe("now");
		expect(formatCountdown("garbage", now)).toBe("now");
	});

	test("timeAgo", () => {
		expect(timeAgo(Date.now())).toBe("just now");
		expect(timeAgo(Date.now() - 3 * 60_000)).toBe("3m ago");
	});
});

describe("misc", () => {
	test("progressRatio clamps", () => {
		expect(progressRatio(5, 10)).toBe(0.5);
		expect(progressRatio(15, 10)).toBe(1);
		expect(progressRatio(1, 0)).toBe(0);
	});

	test("plural", () => {
		expect(plural(1, "ticket")).toBe("1 ticket");
		expect(plural(1200, "ticket")).toBe("1,200 tickets");
	});

	test("htmlToText", () => {
		expect(htmlToText("<p>a &amp; b</p><p>c<br>d</p>")).toBe("a & b\n\nc\nd");
	});
});
