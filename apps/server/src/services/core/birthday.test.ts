// Birthday rules: the player's own calendar day, 29 February, the 24-hour
// fix window, the yearly lock, and remove keeping the lock.
import { describe, expect, test } from "bun:test";

import {
	BIRTHDAY_EDIT_GRACE_MS,
	BIRTHDAY_LOCK_MS,
	birthdayCandidates,
	birthdayChange,
	birthdayInputSchema,
	birthdaySettings,
	isBirthdayOn,
	isBirthdayToday,
	localDate,
} from "./birthday";

const at = (iso: string) => new Date(iso);

describe("isBirthdayToday", () => {
	const owner = (timezone: string) => ({
		birthday: { day: 14, month: 3 },
		settings: { timezone },
	});

	test("UTC when no time zone is set", () => {
		expect(isBirthdayToday(owner(""), at("2027-03-14T00:00:00Z"))).toBe(true);
		expect(isBirthdayToday(owner(""), at("2027-03-14T23:59:59Z"))).toBe(true);
		expect(isBirthdayToday(owner(""), at("2027-03-15T00:00:00Z"))).toBe(false);
	});

	test("starts at the player's own midnight", () => {
		// 16:30 UTC on the 13th is 00:30 on the 14th in Singapore.
		const now = at("2027-03-13T16:30:00Z");
		expect(isBirthdayToday(owner("Asia/Singapore"), now)).toBe(true);
		expect(isBirthdayToday(owner("UTC"), now)).toBe(false);
		// 04:00 UTC on the 15th is still the 14th in Los Angeles.
		const late = at("2027-03-15T04:00:00Z");
		expect(isBirthdayToday(owner("America/Los_Angeles"), late)).toBe(true);
	});

	test("an unknown time zone falls back to UTC", () => {
		const now = at("2027-03-14T12:00:00Z");
		expect(isBirthdayToday(owner("Mars/Olympus"), now)).toBe(true);
	});

	test("no birthday, no badge", () => {
		expect(isBirthdayToday({}, at("2027-03-14T12:00:00Z"))).toBe(false);
		expect(isBirthdayToday(null)).toBe(false);
		expect(
			isBirthdayToday(
				{ birthday: { lockedUntil: at("2028-01-01T00:00:00Z") } },
				at("2027-03-14T12:00:00Z")
			)
		).toBe(false);
	});
});

describe("29 February", () => {
	const leapling = { day: 29, month: 2 };

	test("counts on 28 February in common years only", () => {
		expect(isBirthdayOn(leapling, { day: 28, month: 2, year: 2027 })).toBe(
			true
		);
		expect(isBirthdayOn(leapling, { day: 28, month: 2, year: 2028 })).toBe(
			false
		);
		expect(isBirthdayOn(leapling, { day: 29, month: 2, year: 2028 })).toBe(
			true
		);
		expect(isBirthdayOn(leapling, { day: 1, month: 3, year: 2027 })).toBe(
			false
		);
	});

	test("is a home page candidate on 28 February of a common year", () => {
		const list = birthdayCandidates(at("2027-02-28T12:00:00Z"));
		expect(list).toContainEqual({ day: 29, month: 2 });
		expect(list).toContainEqual({ day: 28, month: 2 });
		expect(list).toContainEqual({ day: 27, month: 2 });
		expect(list).toContainEqual({ day: 1, month: 3 });
	});
});

test("localDate reads the zone's calendar", () => {
	expect(localDate(at("2027-12-31T20:00:00Z"), "Pacific/Kiritimati")).toEqual({
		day: 1,
		month: 1,
		year: 2028,
	});
});

test("input rejects days the month never has", () => {
	expect(birthdayInputSchema.safeParse({ day: 31, month: 4 }).success).toBe(
		false
	);
	expect(birthdayInputSchema.safeParse({ day: 30, month: 2 }).success).toBe(
		false
	);
	expect(birthdayInputSchema.safeParse({ day: 29, month: 2 }).success).toBe(
		true
	);
	expect(birthdayInputSchema.safeParse({ day: 0, month: 1 }).success).toBe(
		false
	);
});

describe("birthdayChange", () => {
	const now = at("2027-06-01T12:00:00Z");
	const later = (ms: number) => new Date(now.getTime() + ms);

	test("first save sets the value and a year's lock", () => {
		const change = birthdayChange(undefined, { day: 5, month: 9 }, now);
		expect(change).toEqual({
			ok: true,
			update: {
				$set: {
					birthday: {
						day: 5,
						lockedUntil: later(BIRTHDAY_LOCK_MS),
						month: 9,
						setAt: now,
					},
				},
			},
		});
	});

	const saved = {
		day: 5,
		lockedUntil: later(BIRTHDAY_LOCK_MS),
		month: 9,
		setAt: now,
	};

	test("free to fix within 24 hours, without moving the lock", () => {
		const change = birthdayChange(
			saved,
			{ day: 6, month: 9 },
			later(BIRTHDAY_EDIT_GRACE_MS - 1)
		);
		expect(change).toEqual({
			ok: true,
			update: { $set: { "birthday.day": 6, "birthday.month": 9 } },
		});
	});

	test("locked after the fix window until the year is up", () => {
		const change = birthdayChange(
			saved,
			{ day: 6, month: 9 },
			later(BIRTHDAY_EDIT_GRACE_MS + 1)
		);
		expect(change).toEqual({ lockedUntil: saved.lockedUntil, ok: false });
		const yearOn = birthdayChange(
			saved,
			{ day: 6, month: 9 },
			later(BIRTHDAY_LOCK_MS)
		);
		expect(yearOn.ok).toBe(true);
	});

	test("saving the same value is a no-op even when locked", () => {
		expect(
			birthdayChange(
				saved,
				{ day: 5, month: 9 },
				later(2 * BIRTHDAY_EDIT_GRACE_MS)
			)
		).toEqual({ ok: true, update: {} });
	});

	test("remove clears the date and keeps the lock", () => {
		const change = birthdayChange(
			saved,
			null,
			later(2 * BIRTHDAY_EDIT_GRACE_MS)
		);
		expect(change).toEqual({
			ok: true,
			update: { $set: { "birthday.day": null, "birthday.month": null } },
		});
		const removed = {
			day: null,
			lockedUntil: saved.lockedUntil,
			month: null,
			setAt: saved.setAt,
		};
		const readd = birthdayChange(
			removed,
			{ day: 1, month: 1 },
			later(2 * BIRTHDAY_EDIT_GRACE_MS)
		);
		expect(readd.ok).toBe(false);
		// Removing again, or with nothing saved, writes nothing.
		expect(birthdayChange(removed, null, now)).toEqual({
			ok: true,
			update: {},
		});
		expect(birthdayChange(undefined, null, now)).toEqual({
			ok: true,
			update: {},
		});
	});

	test("a slip fixed after removing within 24 hours keeps the first lock", () => {
		const removed = {
			day: null,
			lockedUntil: saved.lockedUntil,
			month: null,
			setAt: saved.setAt,
		};
		expect(
			birthdayChange(removed, { day: 7, month: 9 }, later(60_000))
		).toEqual({
			ok: true,
			update: { $set: { "birthday.day": 7, "birthday.month": 9 } },
		});
	});

	test("settings view says when it can change", () => {
		expect(birthdaySettings(saved, later(1000))).toEqual({
			day: 5,
			editableUntil: later(BIRTHDAY_EDIT_GRACE_MS).toISOString(),
			lockedUntil: null,
			month: 9,
		});
		expect(birthdaySettings(saved, later(2 * BIRTHDAY_EDIT_GRACE_MS))).toEqual({
			day: 5,
			editableUntil: null,
			lockedUntil: saved.lockedUntil.toISOString(),
			month: 9,
		});
		expect(birthdaySettings(undefined)).toEqual({
			day: null,
			editableUntil: null,
			lockedUntil: null,
			month: null,
		});
	});
});
