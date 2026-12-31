// The pure rules of the titles: who wins a tie, the minimum, the UTC day and
// week boundaries, the fair comparison of a region owner's XP, and the
// catalogue itself (priority order, wording).
import { describe, expect, test } from "bun:test";
import { PLAYER_REGIONS } from "@hype/contracts/player-regions";
import {
	ALL_TITLES,
	DAILY_TITLES,
	REGION_OWNER_XP_BOOST_PCT,
	REGION_TITLES,
	regionOfTitle,
	regionOwnerId,
	TITLE_TONES,
	titleAmountText,
	titleDef,
	titlePriority,
	titleTooltip,
	titleValueText,
	titleXpBoostPct,
} from "@hype/contracts/titles-catalog";

import {
	addDays,
	dayPeriod,
	dayStart,
	isDayKey,
	utcDayKey,
	weekDays,
	weekPeriod,
	weekStartKey,
} from "./periods";
import { compareRanked, pickWinner, rank, withoutOwnerBoost } from "./rank";

const TITLE_NAME_RE = /^[A-Z][a-z]+(?: [A-Za-z][a-z]*){1,2}$/;

const at = (iso: string) => new Date(iso);
const row = (
	userId: string,
	value: number,
	reachedAt: string | null = null
) => ({
	reachedAt: reachedAt ? at(reachedAt) : null,
	userId,
	value,
});

describe("picking the winner", () => {
	test("the higher number wins, whatever order the rows come in", () => {
		const rows = [row("b", 3), row("a", 7), row("c", 5)];
		expect(rank(rows).map((r) => r.userId)).toEqual(["a", "c", "b"]);
		expect(rank([...rows].reverse()).map((r) => r.userId)).toEqual([
			"a",
			"c",
			"b",
		]);
		// The input is left as it was.
		expect(rows.map((r) => r.userId)).toEqual(["b", "a", "c"]);
	});

	test("a tie goes to whoever got there first", () => {
		const late = row("a", 4, "2026-11-30T20:00:00Z");
		const early = row("z", 4, "2026-11-30T09:00:00Z");
		expect(pickWinner([late, early], 3)?.userId).toBe("z");
		expect(pickWinner([early, late], 3)?.userId).toBe("z");
	});

	test("a tie with no known time (or the same time) goes to the lower user id", () => {
		expect(pickWinner([row("b", 4), row("a", 4)], 3)?.userId).toBe("a");
		const same = "2026-11-30T09:00:00Z";
		expect(pickWinner([row("b", 4, same), row("a", 4, same)], 3)?.userId).toBe(
			"a"
		);
		// A known time beats an unknown one.
		expect(pickWinner([row("a", 4), row("b", 4, same)], 3)?.userId).toBe("b");
		expect(compareRanked(row("a", 4), row("a", 4))).toBe(0);
	});

	test("below the minimum nobody wins: the title rests", () => {
		expect(pickWinner([row("a", 2), row("b", 1)], 3)).toBeNull();
		expect(pickWinner([], 3)).toBeNull();
		expect(pickWinner([row("a", 3)], 3)?.userId).toBe("a");
	});
});

describe("the region owner's bonus does not count toward keeping the title", () => {
	test("the holder's XP is compared without the bonus", () => {
		expect(REGION_OWNER_XP_BOOST_PCT).toBe(15);
		// 115 with the boost is 100 without it: a challenger with 101 wins.
		expect(withoutOwnerBoost(115)).toBe(100);
		const holder = row("holder", withoutOwnerBoost(115));
		const challenger = row("challenger", 101);
		expect(rank([holder, challenger])[0]?.userId).toBe("challenger");
		// The holder keeps it only by out-earning the challenger without it.
		const ahead = row("holder", withoutOwnerBoost(118));
		expect(ahead.value).toBe(102);
		expect(rank([ahead, challenger])[0]?.userId).toBe("holder");
		// Rounded down, never in the holder's favour.
		expect(withoutOwnerBoost(116)).toBe(100);
		expect(withoutOwnerBoost(0)).toBe(0);
	});
});

describe("UTC days and weeks", () => {
	test("a day is 00:00 UTC to the next 00:00 UTC", () => {
		expect(utcDayKey(at("2026-12-01T23:59:59.999Z"))).toBe("2026-12-01");
		expect(utcDayKey(at("2026-12-02T00:00:00.000Z"))).toBe("2026-12-02");
		// A local time far from UTC still falls on its UTC day.
		expect(utcDayKey(at("2026-12-01T23:30:00-08:00"))).toBe("2026-12-02");
		const day = dayPeriod("2026-12-01");
		expect(day.start.toISOString()).toBe("2026-12-01T00:00:00.000Z");
		expect(day.end.toISOString()).toBe("2026-12-02T00:00:00.000Z");
		expect(addDays("2026-12-01", -1)).toBe("2026-11-30");
		expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
	});

	test("day keys are real days", () => {
		expect(isDayKey("2026-12-01")).toBe(true);
		expect(isDayKey("2026-02-30")).toBe(false);
		expect(isDayKey("2026-2-3")).toBe(false);
		expect(isDayKey("yesterday")).toBe(false);
		expect(() => dayStart("2026-13-01")).toThrow(RangeError);
	});

	test("a week is Monday 00:00 UTC to the next Monday", () => {
		// 30 Nov 2026 is a Monday.
		expect(weekStartKey(at("2026-11-30T00:00:00.000Z"))).toBe("2026-11-30");
		expect(weekStartKey(at("2026-12-01T12:00:00.000Z"))).toBe("2026-11-30");
		// Sunday night still belongs to the week that started six days before.
		expect(weekStartKey(at("2026-12-06T23:59:59.999Z"))).toBe("2026-11-30");
		expect(weekStartKey(at("2026-12-07T00:00:00.000Z"))).toBe("2026-12-07");
		const week = weekPeriod("2026-11-30");
		expect(week.start.toISOString()).toBe("2026-11-30T00:00:00.000Z");
		expect(week.end.toISOString()).toBe("2026-12-07T00:00:00.000Z");
		expect(weekDays("2026-11-30")).toEqual([
			"2026-11-30",
			"2026-12-01",
			"2026-12-02",
			"2026-12-03",
			"2026-12-04",
			"2026-12-05",
			"2026-12-06",
		]);
		expect(() => weekPeriod("2026-12-01")).toThrow(RangeError);
	});
});

describe("the catalogue", () => {
	test("eight to ten daily titles, short plain names, at most four tones", () => {
		expect(DAILY_TITLES.length).toBeGreaterThanOrEqual(8);
		expect(DAILY_TITLES.length).toBeLessThanOrEqual(10);
		for (const def of DAILY_TITLES) {
			// Two or three plain words: no punctuation, no emoji.
			expect(def.name).toMatch(TITLE_NAME_RE);
			expect(def.minimum).toBeGreaterThan(1);
			expect(def.period).toBe("day");
		}
		const tones = new Set(DAILY_TITLES.map((def) => def.tone));
		expect(tones.size).toBeLessThanOrEqual(4);
		expect(ALL_TITLES.every((def) => TITLE_TONES.includes(def.tone))).toBe(
			true
		);
		expect(new Set(ALL_TITLES.map((def) => def.id)).size).toBe(
			ALL_TITLES.length
		);
	});

	test("each region owner has a globe and a colour of its own (#1432)", () => {
		const own = PLAYER_REGIONS.length;
		expect(new Set(REGION_TITLES.map((def) => def.icon)).size).toBe(own);
		expect(new Set(REGION_TITLES.map((def) => def.tone)).size).toBe(own);
	});

	test("one region owner title per region; they outrank every daily title", () => {
		expect(REGION_TITLES.map((def) => def.id)).toEqual(
			PLAYER_REGIONS.map((region) => regionOwnerId(region.id))
		);
		const worstRegion = Math.max(
			...REGION_TITLES.map((def) => titlePriority(def.id))
		);
		const bestDaily = Math.min(
			...DAILY_TITLES.map((def) => titlePriority(def.id))
		);
		expect(worstRegion).toBeLessThan(bestDaily);
		expect(titlePriority("gift-giver")).toBe(bestDaily);
		expect(titlePriority("no-such-title")).toBe(ALL_TITLES.length);
		const sea = titleDef(regionOwnerId("sea"));
		expect(sea?.name).toBe("SEA Owner");
		expect(sea?.label).toBe("Owner of Southeast Asia");
		expect(sea?.period).toBe("week");
		expect(regionOfTitle("region-owner:sea")).toBe("sea");
		expect(regionOfTitle("region-owner:mars")).toBeNull();
		expect(regionOfTitle("gift-giver")).toBeNull();
		expect(titleXpBoostPct("region-owner:eu")).toBe(15);
		expect(titleXpBoostPct("gift-giver")).toBe(0);
	});

	test("the winning number in plain words", () => {
		expect(titleValueText("gift-giver", 14)).toBe("gifted 14 players");
		expect(titleValueText("gift-giver", 1)).toBe("gifted 1 player");
		expect(titleValueText("fast-learner", 48_210)).toBe(
			"earned 48,210 XP in game"
		);
		expect(titleValueText("clock-puncher", 22_320)).toBe("played 6 h 12 min");
		expect(titleAmountText("clock-puncher", 7200)).toBe("2 h");
		expect(titleAmountText("clock-puncher", 59)).toBe("0 min");
		expect(titleValueText("arms-dealer", 8)).toBe("sold to 8 buyers");
		// The race says the number only, so that the name keeps the room.
		expect(titleAmountText("coin-shark", 1)).toBe("1 player");
		expect(titleValueText("coin-shark", 3)).toBe("beat 3 players at coinflip");
		expect(titleValueText("region-owner:sea", 412_300)).toBe(
			"earned 412,300 XP in game"
		);
		expect(titleTooltip({ id: "gift-giver", others: ["Lives in Spawn"] })).toBe(
			"Secret Saxton, title of the day. Also holds Lives in Spawn"
		);
		expect(titleTooltip({ id: "region-owner:sea" })).toBe(
			"Owner of Southeast Asia, region owner this week"
		);
		expect(titleTooltip({ id: "no-such-title" })).toBe("");
	});
});
