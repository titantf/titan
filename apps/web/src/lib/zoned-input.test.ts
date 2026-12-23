/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	inZone,
	shiftInput,
	storedDraft,
	typedDraft,
	typedInstant,
} from "./zoned-input";

const DAY = 86_400_000;
const SINGAPORE = "Asia/Singapore";
const NEW_YORK = "America/New_York";
const STORED = "2026-12-01T03:41:30.000Z";

describe("date fields in a zone", () => {
	test("a day later is the same time of day when the clocks change", () => {
		// New York springs forward on 14 March 2027.
		const next = shiftInput("2027-03-13T18:00", DAY);
		expect(next).toBe("2027-03-14T18:00");
		expect(typedInstant("2027-03-13T18:00", NEW_YORK)).toBe(
			"2027-03-13T23:00:00.000Z"
		);
		expect(typedInstant(next, NEW_YORK)).toBe("2027-03-14T22:00:00.000Z");
		expect(shiftInput("2026-12-31T23:30", DAY)).toBe("2027-01-01T23:30");
		expect(shiftInput("", DAY)).toBe("");
	});

	test("an untouched value is the stored moment, seconds and all", () => {
		expect(typedInstant("2026-12-01T11:41", SINGAPORE, STORED)).toBe(STORED);
		expect(typedInstant("2026-12-01T11:42", SINGAPORE, STORED)).toBe(
			"2026-12-01T03:42:00.000Z"
		);
		expect(typedInstant("", SINGAPORE, STORED)).toBeNull();
		expect(typedInstant("", SINGAPORE)).toBeNull();
		// 01:30 comes twice on 1 November 2026: the stored one is the second.
		const second = "2026-11-01T06:30:00.000Z";
		expect(typedInstant("2026-11-01T01:30", NEW_YORK, second)).toBe(second);
	});

	test("a stored moment moves to the zone once it is known", () => {
		const draft = storedDraft(STORED);
		expect(draft).toEqual({
			instant: STORED,
			text: "2026-12-01T03:41",
			zone: "UTC",
		});
		expect(inZone(draft, SINGAPORE)).toEqual({
			instant: STORED,
			text: "2026-12-01T11:41",
			zone: SINGAPORE,
		});
		expect(inZone(storedDraft(null), SINGAPORE)).toEqual({
			instant: null,
			text: "",
			zone: SINGAPORE,
		});
	});

	test("typed text stays as typed, and moves when the zone changes", () => {
		const half = typedDraft("0002-12-01T10:00", SINGAPORE);
		expect(inZone(half, SINGAPORE).text).toBe("0002-12-01T10:00");
		const typed = typedDraft("2026-12-01T20:00", SINGAPORE);
		expect(typed.instant).toBe("2026-12-01T12:00:00.000Z");
		expect(inZone(typed, NEW_YORK)).toEqual({
			instant: "2026-12-01T12:00:00.000Z",
			text: "2026-12-01T07:00",
			zone: NEW_YORK,
		});
	});
});
