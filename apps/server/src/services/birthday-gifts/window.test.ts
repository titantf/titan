// The gift window (pure): from the start of the birthday in the receiver's
// own time zone until BIRTHDAY_GIFT_WINDOW_DAYS days after it; 29 February
// counts on 28 February in common years; the birthday year is the year the
// birthday started.
import { describe, expect, test } from "bun:test";

import { BIRTHDAY_GIFT_WINDOW_DAYS } from "@hype/contracts/birthday-gifts";

import { giftWindow } from "./window";

const utc = (y: number, m: number, d: number, h = 0, min = 0) =>
	new Date(Date.UTC(y, m - 1, d, h, min));

const holder = (day: number, month: number, timezone?: string) => ({
	birthday: { day, month },
	settings: timezone ? { timezone } : {},
});

describe("giftWindow", () => {
	test("no birthday on file: never open", () => {
		expect(giftWindow({}, utc(2026, 6, 15))).toBeNull();
		expect(giftWindow(null, utc(2026, 6, 15))).toBeNull();
		expect(
			giftWindow({ birthday: { day: null, month: null } }, utc(2026, 6, 15))
		).toBeNull();
	});

	test("opens on the day, stays open the window, then closes", () => {
		const h = holder(15, 6);
		expect(giftWindow(h, utc(2026, 6, 14, 23, 59))).toBeNull();
		expect(giftWindow(h, utc(2026, 6, 15))).toEqual({
			birthdayYear: 2026,
			daysLeft: BIRTHDAY_GIFT_WINDOW_DAYS,
			today: true,
		});
		expect(giftWindow(h, utc(2026, 6, 22, 23, 59))).toEqual({
			birthdayYear: 2026,
			daysLeft: 0,
			today: false,
		});
		expect(giftWindow(h, utc(2026, 6, 23))).toBeNull();
	});

	test("the receiver's own time zone decides", () => {
		// Kiritimati is UTC+14, Pago Pago UTC-11.
		const east = holder(15, 6, "Pacific/Kiritimati");
		const west = holder(15, 6, "Pacific/Pago_Pago");
		expect(giftWindow(east, utc(2026, 6, 14, 9, 59))).toBeNull();
		expect(giftWindow(east, utc(2026, 6, 14, 10))?.today).toBe(true);
		expect(giftWindow(west, utc(2026, 6, 15, 10, 59))).toBeNull();
		expect(giftWindow(west, utc(2026, 6, 15, 11))?.today).toBe(true);
		// An unknown zone falls back to UTC.
		expect(
			giftWindow(holder(15, 6, "Mars/Olympus"), utc(2026, 6, 15))?.today
		).toBe(true);
	});

	test("a birthday window across new year belongs to the old year", () => {
		const h = holder(30, 12);
		expect(giftWindow(h, utc(2026, 12, 30))?.birthdayYear).toBe(2026);
		expect(giftWindow(h, utc(2027, 1, 5))).toEqual({
			birthdayYear: 2026,
			daysLeft: 1,
			today: false,
		});
		// Started on 1 January in UTC+14 while it is still 31 December in UTC.
		const ny = holder(1, 1, "Pacific/Kiritimati");
		expect(giftWindow(ny, utc(2026, 12, 31, 10))).toEqual({
			birthdayYear: 2027,
			daysLeft: BIRTHDAY_GIFT_WINDOW_DAYS,
			today: true,
		});
	});

	test("29 February counts on 28 February in common years", () => {
		const leap = holder(29, 2);
		expect(giftWindow(leap, utc(2026, 2, 28))?.today).toBe(true);
		expect(giftWindow(leap, utc(2026, 3, 1))?.today).toBe(false);
		expect(giftWindow(leap, utc(2028, 2, 28))).toBeNull();
		expect(giftWindow(leap, utc(2028, 2, 29))?.today).toBe(true);
	});
});
