/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	dayCount,
	daysUntil,
	inDaysIso,
	plusState,
	roleEnd,
} from "./people-format";

const NOW = Date.UTC(2026, 11, 1, 12, 0, 0);
const DAY = 86_400_000;
const at = (days: number) => new Date(NOW + days * DAY).toISOString();
const LIFETIME = "9999-12-31T00:00:00.000Z";

describe("daysUntil", () => {
	test("rounds up, never negative", () => {
		expect(daysUntil(at(3), NOW)).toBe(3);
		expect(daysUntil(new Date(NOW + 1000), NOW)).toBe(1);
		expect(daysUntil(at(2.2), NOW)).toBe(3);
		expect(daysUntil(at(-4), NOW)).toBe(0);
		expect(daysUntil(null, NOW)).toBe(0);
		expect(daysUntil("not a date", NOW)).toBe(0);
	});

	test("dayCount", () => {
		expect(dayCount(1)).toBe("1 day");
		expect(dayCount(12)).toBe("12 days");
	});
});

describe("plusState", () => {
	test("never had it", () => {
		expect(plusState({ plusUntil: null }, NOW)).toEqual({ kind: "none" });
		expect(plusState({}, NOW)).toEqual({ kind: "none" });
	});

	test("ended", () => {
		expect(plusState({ plusUntil: at(-5) }, NOW)).toEqual({
			kind: "ended",
			until: at(-5),
		});
	});

	test("active with the days left", () => {
		expect(plusState({ plusUntil: at(20) }, NOW)).toEqual({
			daysLeft: 20,
			kind: "active",
			until: at(20),
		});
	});

	test("lifetime", () => {
		expect(plusState({ plusLifetime: true, plusUntil: LIFETIME }, NOW)).toEqual(
			{ kind: "lifetime" }
		);
	});

	test("a staff perk is not a subscription, also when it is permanent", () => {
		expect(
			plusState(
				{ plusLifetime: true, plusStaffPerk: true, plusUntil: LIFETIME },
				NOW
			)
		).toEqual({ kind: "staff" });
		expect(plusState({ plusStaffPerk: true, plusUntil: at(30) }, NOW)).toEqual({
			kind: "staff",
		});
	});
});

describe("roleEnd", () => {
	test("permanent, later, soon, ended", () => {
		expect(roleEnd(null, NOW)).toEqual({ kind: "permanent" });
		expect(roleEnd(at(90), NOW)).toEqual({ daysLeft: 90, kind: "later" });
		expect(roleEnd(at(15), NOW)).toEqual({ daysLeft: 15, kind: "later" });
		expect(roleEnd(at(14), NOW)).toEqual({ daysLeft: 14, kind: "soon" });
		expect(roleEnd(at(13.2), NOW)).toEqual({ daysLeft: 14, kind: "soon" });
		expect(roleEnd(at(0.5), NOW)).toEqual({ daysLeft: 1, kind: "soon" });
		expect(roleEnd(at(-1), NOW)).toEqual({ kind: "ended" });
	});
});

describe("inDaysIso", () => {
	test("whole minutes, in UTC", () => {
		expect(inDaysIso(30, NOW + 42_123)).toBe("2026-12-31T12:00:00.000Z");
		expect(inDaysIso(365, NOW)).toBe("2027-12-01T12:00:00.000Z");
	});
});
