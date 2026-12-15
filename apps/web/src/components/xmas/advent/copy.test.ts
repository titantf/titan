/// <reference types="bun" />
// The words of the advent calendar: door labels for screen readers, the home
// band's line for each state, reward names, and the shared date helpers.
import { describe, expect, test } from "bun:test";

import type {
	AdventCalendarView,
	AdventDoor,
	AdventState,
	AdventViewer,
} from "@hype/contracts/advent";

import { formatCountdown } from "../shared/countdown";
import { utcDayLabel, utcDayRange } from "../shared/season";
import { bandLine, doorLabel, glyphOf, rewardText } from "./copy";

const door = (extra: Partial<AdventDoor> = {}): AdventDoor => ({
	date: "2026-12-12",
	day: 12,
	flavour: null,
	openedAt: null,
	reduced: false,
	reward: null,
	snowReady: false,
	state: "today",
	...extra,
});

const calendar = (today: AdventDoor): AdventCalendarView => ({
	closesAt: "2027-01-16T00:00:00.000Z",
	doors: [today],
	firstDate: "2026-12-01",
	lastDate: "2026-12-25",
	lastDoorPlusMonths: 0,
	liveAt: "2026-12-01T00:00:00.000Z",
	nextDoorAt: "2026-12-13T00:00:00.000Z",
	phase: "open",
	snow: null,
	streakKeepsake: false,
	today: today.day,
	todayDate: "2026-12-12",
	year: 2026,
});

const viewer = (extra: Partial<AdventViewer> = {}): AdventViewer => ({
	banned: false,
	fullRewards: true,
	keepsake: null,
	opened: 0,
	playedTodaySeconds: 18 * 60 + 59,
	snowAllowance: 0,
	streak: { from: null, intact: false },
	totalPlaySeconds: 90_000,
	...extra,
});

const state = (
	today: AdventDoor,
	who: AdventViewer | null,
	extra: Partial<AdventCalendarView> = {}
): AdventState => ({ calendar: { ...calendar(today), ...extra }, viewer: who });

describe("dates", () => {
	test("a UTC day reads the same everywhere", () => {
		expect(utcDayLabel("2026-12-12")).toBe("12 December");
		expect(utcDayLabel("2027-01-15")).toBe("15 January");
		expect(utcDayRange("2026-12-01", "2026-12-25")).toBe("1 to 25 December");
		expect(utcDayRange("2026-11-20", "2026-12-14")).toBe(
			"20 November to 14 December"
		);
	});

	test("the countdown", () => {
		expect(formatCountdown(0)).toBe("00:00:00");
		expect(formatCountdown(11_564_000)).toBe("03:12:44");
		expect(formatCountdown(86_400_000 + 61_000)).toBe("1 day 00:01:01");
		expect(formatCountdown(-5)).toBe("00:00:00");
	});
});

describe("rewards", () => {
	test("names", () => {
		expect(rewardText({ amount: 1000, kind: "credits" })).toBe(
			"$10.00 credits"
		);
		expect(rewardText({ amount: 1, kind: "gems" })).toBe("1 gem");
		expect(rewardText({ amount: 20, kind: "luckycoins" })).toBe(
			"20 lucky coins"
		);
		expect(rewardText({ amount: 1, kind: "plus" })).toBe("1 month of Titan+");
		expect(rewardText({ amount: 12, kind: "plus" })).toBe(
			"12 months of Titan+"
		);
	});

	test("the cut-out in an opened window is the most special part", () => {
		const chest = {
			chest: true,
			description: "",
			image: "",
			itemId: "a",
			kind: "item" as const,
			name: "Rare Chest",
			quality: "Rare",
			quantity: 1,
		};
		expect(glyphOf(null)).toBeNull();
		expect(glyphOf([{ amount: 1, kind: "credits" }])).toBe("credits");
		expect(
			glyphOf([
				{ amount: 1, kind: "credits" },
				{ amount: 5, kind: "gems" },
			])
		).toBe("gems");
		expect(glyphOf([{ amount: 1, kind: "credits" }, chest])).toBe("chest");
		expect(glyphOf([{ ...chest, chest: false }])).toBe("item");
		expect(glyphOf([chest, { amount: 1, kind: "plus" }])).toBe("plus");
	});
});

describe("door labels", () => {
	test("every state says the number, the date and what it is", () => {
		expect(doorLabel(door(), viewer())).toBe(
			"Door 12, 12 December, today, 18 of 30 minutes played"
		);
		expect(doorLabel(door(), null)).toBe(
			"Door 12, 12 December, today, sign in to open"
		);
		expect(doorLabel(door({ state: "ready" }), viewer())).toBe(
			"Door 12, 12 December, today, ready to open"
		);
		expect(
			doorLabel(
				door({
					reward: [{ amount: 15_000, kind: "credits" }],
					state: "opened",
				}),
				viewer()
			)
		).toBe("Door 12, 12 December, opened: $150.00 credits");
		expect(doorLabel(door({ state: "missed" }), viewer())).toBe(
			"Door 12, 12 December, missed, shut"
		);
		expect(doorLabel(door({ state: "future" }), viewer())).toBe(
			"Door 12, 12 December, not open yet"
		);
		expect(
			doorLabel(door({ snowReady: true, state: "snowed" }), viewer())
		).toBe("Door 12, 12 December, snowed in, ready to dig out");
	});
});

describe("the home band", () => {
	test("says what today's door needs", () => {
		expect(bandLine(state(door(), viewer()))).toBe(
			"18 of 30 minutes played today for door 12"
		);
		expect(bandLine(state(door({ state: "ready" }), viewer()))).toBe(
			"door 12 is ready"
		);
		expect(bandLine(state(door(), null))).toContain("Sign in");
		expect(bandLine(state(door({ state: "opened" }), viewer()))).toContain(
			"00:00 UTC"
		);
	});

	test("is hidden without a calendar, outside the open phase and for banned accounts", () => {
		expect(bandLine({ calendar: null, viewer: null })).toBeNull();
		expect(bandLine(state(door(), viewer(), { phase: "keepsake" }))).toBeNull();
		expect(bandLine(state(door(), viewer(), { phase: "upcoming" }))).toBeNull();
		expect(bandLine(state(door(), viewer({ banned: true })))).toBeNull();
	});
});
