/// <reference types="bun" />

import {
	afterEach,
	beforeEach,
	describe,
	expect,
	setSystemTime,
	test,
} from "bun:test";

import {
	countLabel,
	countLabelFull,
	formatBytes,
	formatClock,
	formatCredits,
	formatDate,
	formatDateTime,
	formatMoney,
	percentShares,
	timeAgo,
} from "@/lib/format";
import { shortcutLabel } from "./shortcut";

describe("timeAgo", () => {
	const NOW = Date.parse("2026-12-24T18:00:00Z");
	const at = (seconds: number) => new Date(NOW + seconds * 1000);
	beforeEach(() => {
		setSystemTime(new Date(NOW));
	});
	afterEach(() => {
		setSystemTime();
	});

	test("counts both ways by default (an event starts in the future)", () => {
		expect(timeAgo(at(-180))).toBe("3 minutes ago");
		expect(timeAgo(at(7200))).toBe("in 2 hours");
	});

	test("never says 60 seconds, 60 minutes or 24 hours", () => {
		expect(timeAgo(at(-59.7))).toBe("1 minute ago");
		expect(timeAgo(at(-3590))).toBe("1 hour ago");
		expect(timeAgo(at(-85_000))).toBe("1 day ago");
		expect(timeAgo(at(85_000))).toBe("in 1 day");
		expect(timeAgo(at(-59))).toBe("59 seconds ago");
	});

	test("something that happened is never in the future (#249)", () => {
		for (const seconds of [1, 90, 0, -3]) {
			expect(timeAgo(at(seconds), { past: true })).toBe("just now");
		}
		expect(timeAgo(at(-30), { past: true })).toBe("30 seconds ago");
		expect(timeAgo(at(-180), { past: true })).toBe("3 minutes ago");
	});

	test("never names a calendar day, month or year it only counted", () => {
		const hour = 3600;
		const day = 24 * hour;
		// 35 hours from 18:00 is 05:00 of the day after tomorrow.
		expect(timeAgo(at(35 * hour))).toBe("in 1 day");
		expect(timeAgo(at(-35 * hour))).toBe("1 day ago");
		expect(timeAgo(at(-8 * day))).toBe("1 week ago");
		expect(timeAgo(at(-40 * day))).toBe("1 month ago");
		expect(timeAgo(at(-400 * day))).toBe("1 year ago");
		expect(timeAgo(at(0))).toBe("now");
	});

	test("counts only the years that are over", () => {
		const day = 86_400;
		expect(timeAgo(at(-700 * day))).toBe("1 year ago");
		expect(timeAgo(at(-2431 * day))).toBe("6 years ago");
	});
});

describe("formatCredits", () => {
	test("keeps the legacy $ prefix, with an explicit unit on demand", () => {
		expect(formatCredits(43_565)).toBe("$435.65");
		expect(formatCredits(43_565, { unit: true })).toBe("$435.65 credits");
	});
});

describe("formatMoney", () => {
	test("formats in the given currency, never a bare $ for non-USD", () => {
		expect(formatMoney(12.5, "USD")).toBe("$12.50");
		expect(formatMoney(135, "sgd", { decimals: 0 })).toBe("SGD\u00a0135");
		expect(formatMoney(135, "SGD")).not.toStartWith("$");
	});

	test("unknown currency codes fall back to amount + code", () => {
		expect(formatMoney(3, "NOT A CODE")).toBe("3.00 NOT A CODE");
	});
});

describe("percentShares", () => {
	test("sums to 100 (5/5/4 → 36/36/28, not 101)", () => {
		const shares = percentShares([5, 5, 4]);
		expect(shares).toEqual([36, 36, 28]);
		expect(shares.reduce((a, b) => a + b, 0)).toBe(100);
	});
	test("thirds and zero totals", () => {
		expect(percentShares([1, 1, 1]).reduce((a, b) => a + b, 0)).toBe(100);
		expect(percentShares([0, 0])).toEqual([0, 0]);
		expect(percentShares([3, 0])).toEqual([100, 0]);
	});
});

describe("dates", () => {
	test("one locale whatever the browser's, em dash when empty", () => {
		const d = new Date(2026, 2, 4, 15, 7);
		expect(formatDate(d)).toBe("Mar 4, 2026");
		expect(formatDateTime(d)).toBe("Mar 4, 2026, 3:07 PM");
		expect(formatDate(null)).toBe("—");
	});
});

describe("countLabel", () => {
	test("pluralises with Intl rules and groups thousands", () => {
		expect(countLabel(1, "item")).toBe("1 item");
		expect(countLabel(1200, "item")).toBe("1,200 items");
		expect(countLabel(2, "box", "boxes")).toBe("2 boxes");
	});

	test("the full one keeps every digit", () => {
		expect(countLabelFull(1, "gem")).toBe("1 gem");
		expect(countLabelFull(12_400, "gem")).toBe("12,400 gems");
	});
});

describe("formatClock", () => {
	test("minutes and zero-padded seconds, floored, never negative", () => {
		expect(formatClock(75_400)).toBe("1:15");
		expect(formatClock(9000)).toBe("0:09");
		expect(formatClock(30 * 60_000)).toBe("30:00");
		expect(formatClock(0)).toBe("0:00");
		expect(formatClock(-5000)).toBe("0:00");
	});
});

describe("shortcutLabel", () => {
	test("⌘K on Apple platforms, Ctrl K elsewhere", () => {
		expect(shortcutLabel("MacIntel")).toBe("⌘K");
		expect(shortcutLabel("macOS")).toBe("⌘K");
		expect(shortcutLabel("Win32")).toBe("Ctrl K");
		expect(shortcutLabel("Linux x86_64")).toBe("Ctrl K");
	});
});

describe("formatBytes", () => {
	test("KiB under a MiB, one decimal under 10 MiB, whole MiB, then GiB", () => {
		expect(formatBytes(1)).toBe("1 KiB");
		expect(formatBytes(640 * 1024)).toBe("640 KiB");
		expect(formatBytes(8.42 * 1024 * 1024)).toBe("8.4 MiB");
		expect(formatBytes(3 * 1024 * 1024)).toBe("3 MiB");
		expect(formatBytes(512 * 1024 * 1024)).toBe("512 MiB");
		expect(formatBytes(1.5 * 1024 ** 3)).toBe("1.5 GiB");
	});
});
