import { describe, expect, test } from "bun:test";
import { birthdayGiftPath } from "@hype/contracts/birthday-gifts";
import {
	birthdayGiftHref,
	birthdayIn,
	daysInMonth,
	daysUntilBirthday,
	formatBirthday,
	isValidBirthday,
	untilText,
	upcomingBirthdays,
} from "./birthday";

const at = (iso: string) => new Date(`${iso}T12:00:00.000Z`);

describe("birthday dates", () => {
	test("month lengths count 29 February", () => {
		expect(daysInMonth(2)).toBe(29);
		expect(daysInMonth(4)).toBe(30);
		expect(daysInMonth(12)).toBe(31);
	});

	test("only real dates are valid", () => {
		expect(isValidBirthday({ day: 29, month: 2 })).toBe(true);
		expect(isValidBirthday({ day: 31, month: 4 })).toBe(false);
		expect(isValidBirthday({ day: 0, month: 1 })).toBe(false);
		expect(isValidBirthday({ day: 1, month: 13 })).toBe(false);
		expect(isValidBirthday({ day: 1.5, month: 1 })).toBe(false);
		expect(isValidBirthday(null)).toBe(false);
	});

	test("formats without a year", () => {
		expect(formatBirthday({ day: 14, month: 3 })).toBe("14 March");
	});

	test("29 February lands on 28 February off leap years", () => {
		expect(birthdayIn({ day: 29, month: 2 }, 2027).toISOString()).toBe(
			"2027-02-28T00:00:00.000Z"
		);
		expect(birthdayIn({ day: 29, month: 2 }, 2028).toISOString()).toBe(
			"2028-02-29T00:00:00.000Z"
		);
	});
});

describe("counting down", () => {
	test("0 on the day, then the next year after it", () => {
		const b = { day: 29, month: 11 };
		expect(daysUntilBirthday(b, at("2026-11-29"))).toBe(0);
		expect(daysUntilBirthday(b, at("2026-11-28"))).toBe(1);
		expect(daysUntilBirthday(b, at("2026-11-30"))).toBe(364);
	});

	test("crosses the new year", () => {
		expect(daysUntilBirthday({ day: 2, month: 1 }, at("2026-12-30"))).toBe(3);
	});

	test("words", () => {
		expect(untilText(0)).toBe("Today");
		expect(untilText(1)).toBe("Tomorrow");
		expect(untilText(5)).toBe("In 5 days");
	});

	test("upcoming: soonest first, hidden and far ones left out", () => {
		const people = [
			{ birthday: { day: 5, month: 12 }, name: "far" },
			{ birthday: { day: 1, month: 12 }, name: "soon" },
			{ birthday: null, name: "hidden" },
			{ birthday: { day: 29, month: 11 }, name: "today" },
		];
		const list = upcomingBirthdays(people, 3, at("2026-11-29"));
		expect(list.map((p) => [p.name, p.days])).toEqual([
			["today", 0],
			["soon", 2],
		]);
	});
});

test("gift link opens the birthday gift flow for the player, not the gift card shop", () => {
	expect(birthdayGiftHref("76561198000000001")).toBe(
		"/inventory/gift?to=76561198000000001"
	);
	expect(birthdayGiftHref("76561198000000001")).toBe(
		birthdayGiftPath("76561198000000001")
	);
	expect(birthdayGiftHref("76561198000000001")).not.toContain("/gifts");
});
