import { describe, expect, test } from "bun:test";

import { SEEN_BADGE_ID_PATTERN } from "./core";
import {
	isNewSince,
	joinedSince,
	NEW_FOR_DAYS,
	settingMarkId,
} from "./new-marks";
import { settingDates } from "./setting-dates";

const DAY_MS = 24 * 60 * 60 * 1000;
const SINCE = "2026-12-20";
const LIVE = Date.parse(SINCE);

describe("what is new to a player (titan#2914, titan#3001)", () => {
	test("for 30 days from its day", () => {
		const end = LIVE + NEW_FOR_DAYS * DAY_MS;
		expect(NEW_FOR_DAYS).toBe(30);
		expect(isNewSince(SINCE, 0, LIVE - 1)).toBe(false);
		expect(isNewSince(SINCE, 0, LIVE)).toBe(true);
		expect(isNewSince(SINCE, 0, end - 1)).toBe(true);
		expect(isNewSince(SINCE, 0, end)).toBe(false);
	});

	test("only what came after the player joined", () => {
		expect(isNewSince(SINCE, LIVE - 1, LIVE + DAY_MS)).toBe(true);
		expect(isNewSince(SINCE, LIVE, LIVE + DAY_MS)).toBe(false);
		expect(isNewSince(SINCE, LIVE + 1, LIVE + DAY_MS)).toBe(false);
	});

	test("an account without a join date is an old one", () => {
		expect(joinedSince(null)).toBe(0);
		expect(joinedSince(undefined)).toBe(0);
		expect(joinedSince("never")).toBe(0);
		expect(joinedSince("2026-12-20T10:00:00.000Z")).toBe(
			LIVE + 10 * 60 * 60 * 1000
		);
	});

	test("every dated setting has an id of its own that the seen list takes", () => {
		const ids = settingDates().map(({ key }) => settingMarkId(key));
		expect(settingMarkId("mvmTimerClock")).toBe("s-mvmtimerclock");
		expect(new Set(ids).size).toBe(ids.length);
		for (const id of ids) {
			expect(id).toMatch(SEEN_BADGE_ID_PATTERN);
		}
	});
});
