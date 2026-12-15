/// <reference types="bun" />
// Advent calendar rules without a database: phases, the state of a door for
// every case, the UTC day edges, the snow rule, the 5 hour rule, the streak
// and the totals of the default calendar.
import { describe, expect, test } from "bun:test";

import {
	ADVENT_CONSOLATION_CENTS,
	ADVENT_DOORS,
	ADVENT_PLAY_SECONDS,
	ADVENT_REWARD_CAPS,
	ADVENT_TOTAL_PLAY_SECONDS,
} from "@hype/contracts/advent-rules";
import { mongoose } from "@hype/db";

import { calendarFields } from "./calendar";
import { ADVENT_DEFAULT_PLAN, planTotals, resolvePlan } from "./plan";
import {
	baseDoorState,
	type CalendarLike,
	calendarPhase,
	nextDoorAt,
	type PartLike,
	payable,
	snowOpen,
	snowStanding,
	snowWindow,
	streakOf,
	utcDayKey,
} from "./rules";

const at = (iso: string) => new Date(iso);
const TEN_CREDITS: PartLike[] = [{ amount: 1000, kind: "credits" }];

function calendar(liveAt: string): CalendarLike {
	return calendarFields({
		firstDate: "2026-12-01",
		liveAt: at(liveAt),
		plan: {
			missingItems: [],
			rewards: Array.from({ length: ADVENT_DOORS }, () => ({
				flavour: "",
				reward: TEN_CREDITS,
			})),
		},
		year: 2026,
	});
}

const doorOf = (cal: CalendarLike, day: number) => {
	const door = cal.doors.find((d) => d.day === day);
	if (!door) {
		throw new Error(`no door ${day}`);
	}
	return door;
};

describe("calendar shape", () => {
	const cal = calendar("2026-12-01T00:00:00.000Z");

	test("25 doors on 1 to 25 December, keepsake wall until 16 January", () => {
		expect(cal.doors).toHaveLength(25);
		expect(doorOf(cal, 1).date).toBe("2026-12-01");
		expect(doorOf(cal, 25).date).toBe("2026-12-25");
		expect(cal.closesAt.toISOString()).toBe("2027-01-16T00:00:00.000Z");
	});

	test("phases: upcoming, open, keepsake, closed", () => {
		expect(calendarPhase(cal, at("2026-11-30T23:59:59.999Z"))).toBe("upcoming");
		expect(calendarPhase(cal, at("2026-12-01T00:00:00.000Z"))).toBe("open");
		expect(calendarPhase(cal, at("2026-12-25T23:59:59.999Z"))).toBe("open");
		expect(calendarPhase(cal, at("2026-12-26T00:00:00.000Z"))).toBe("keepsake");
		expect(calendarPhase(cal, at("2027-01-15T23:59:59.999Z"))).toBe("keepsake");
		expect(calendarPhase(cal, at("2027-01-16T00:00:00.000Z"))).toBe("closed");
	});

	test("the next door opens at 00:00 UTC; none after the last", () => {
		expect(nextDoorAt(cal, at("2026-12-12T15:00:00Z"))?.toISOString()).toBe(
			"2026-12-13T00:00:00.000Z"
		);
		expect(nextDoorAt(cal, at("2026-12-25T10:00:00Z"))).toBeNull();
	});
});

describe("door state without a viewer", () => {
	const cal = calendar("2026-12-01T00:00:00.000Z");

	test("today, future and missed on an ordinary day", () => {
		const now = at("2026-12-12T15:00:00Z");
		expect(baseDoorState(cal, doorOf(cal, 12), now)).toBe("today");
		expect(baseDoorState(cal, doorOf(cal, 13), now)).toBe("future");
		expect(baseDoorState(cal, doorOf(cal, 11), now)).toBe("missed");
		expect(baseDoorState(cal, doorOf(cal, 1), now)).toBe("missed");
	});

	test("a door is today's from 00:00:00.000 to 23:59:59.999 UTC only", () => {
		const door = doorOf(cal, 12);
		expect(baseDoorState(cal, door, at("2026-12-11T23:59:59.999Z"))).toBe(
			"future"
		);
		expect(baseDoorState(cal, door, at("2026-12-12T00:00:00.000Z"))).toBe(
			"today"
		);
		expect(baseDoorState(cal, door, at("2026-12-12T23:59:59.999Z"))).toBe(
			"today"
		);
		expect(baseDoorState(cal, door, at("2026-12-13T00:00:00.000Z"))).toBe(
			"missed"
		);
	});

	test("a local evening in another time zone is still the UTC day", () => {
		// 12 December 08:30 in Singapore is 00:30 UTC on the 12th.
		expect(utcDayKey(at("2026-12-12T08:30:00+08:00"))).toBe("2026-12-12");
		// 11 December 19:30 in New York is 00:30 UTC on the 12th.
		expect(utcDayKey(at("2026-12-11T19:30:00-05:00"))).toBe("2026-12-12");
	});

	test("before live every door is future; after the 25th every door is shut", () => {
		const late = calendar("2026-12-05T10:00:00.000Z");
		expect(
			baseDoorState(late, doorOf(late, 3), at("2026-12-05T09:00:00Z"))
		).toBe("future");
		expect(
			baseDoorState(cal, doorOf(cal, 25), at("2026-12-26T00:00:00Z"))
		).toBe("missed");
		expect(baseDoorState(cal, doorOf(cal, 3), at("2027-01-10T00:00:00Z"))).toBe(
			"missed"
		);
	});
});

describe("snowed-in doors", () => {
	// Went live on 4 December at 14:20 UTC: doors 1 to 3 are snowed in.
	const cal = calendar("2026-12-04T14:20:00.000Z");
	const snow = snowWindow(cal);

	test("doors dated before the live day are snowed in; that day's door is not", () => {
		expect(snow?.doors).toEqual([1, 2, 3]);
		expect(snow?.days[0]).toBe("2026-12-04");
		expect(snow?.days).toHaveLength(7);
		expect(snow?.lastDate).toBe("2026-12-10");
		const now = at("2026-12-04T15:00:00Z");
		expect(baseDoorState(cal, doorOf(cal, 3), now)).toBe("snowed");
		expect(baseDoorState(cal, doorOf(cal, 4), now)).toBe("today");
	});

	test("a calendar that is live from door 1 has no snow", () => {
		expect(snowWindow(calendar("2026-12-01T00:00:00.000Z"))).toBeNull();
		expect(snowWindow(calendar("2026-11-20T00:00:00.000Z"))).toBeNull();
	});

	test("they shut after 7 days: open on the 10th, missed on the 11th", () => {
		expect(snowOpen(snow, "open", "2026-12-10")).toBe(true);
		expect(snowOpen(snow, "open", "2026-12-11")).toBe(false);
		expect(snowOpen(snow, "keepsake", "2026-12-10")).toBe(false);
		expect(
			baseDoorState(cal, doorOf(cal, 1), at("2026-12-10T23:59:59.999Z"))
		).toBe("snowed");
		expect(
			baseDoorState(cal, doorOf(cal, 1), at("2026-12-11T00:00:00.000Z"))
		).toBe("missed");
	});

	test("a door missed after going live is missed, not snowed in", () => {
		expect(baseDoorState(cal, doorOf(cal, 4), at("2026-12-06T12:00:00Z"))).toBe(
			"missed"
		);
	});

	test("the snow days never run past the last door", () => {
		const veryLate = snowWindow(calendar("2026-12-23T08:00:00.000Z"));
		expect(veryLate?.days).toEqual(["2026-12-23", "2026-12-24", "2026-12-25"]);
		expect(veryLate?.doors).toHaveLength(22);
	});

	test("one door per day played, oldest first", () => {
		if (!snow) {
			throw new Error("expected snow");
		}
		const played = new Map<string, number>();
		const standing = (opened: number, today: string) =>
			snowStanding({ opened, played, snow, today });
		// Nothing played: nothing to dig out.
		expect(standing(0, "2026-12-05")).toEqual({ allowance: 0, next: null });
		// 29 minutes 59 seconds is not a played day.
		played.set("2026-12-04", ADVENT_PLAY_SECONDS - 1);
		expect(standing(0, "2026-12-05").allowance).toBe(0);
		played.set("2026-12-04", ADVENT_PLAY_SECONDS);
		expect(standing(0, "2026-12-05")).toEqual({ allowance: 1, next: 1 });
		expect(standing(1, "2026-12-05")).toEqual({ allowance: 0, next: null });
		// A second played day digs out the second door.
		played.set("2026-12-05", ADVENT_PLAY_SECONDS);
		expect(standing(1, "2026-12-05")).toEqual({ allowance: 1, next: 2 });
		// Days played add up: two played days, nothing dug out yet.
		expect(standing(0, "2026-12-06")).toEqual({ allowance: 2, next: 1 });
		// A day that has not come yet never counts.
		played.set("2026-12-09", ADVENT_PLAY_SECONDS);
		expect(standing(2, "2026-12-06")).toEqual({ allowance: 0, next: null });
		// Never more than the snowed-in doors that are left.
		for (const day of snow.days) {
			played.set(day, ADVENT_PLAY_SECONDS);
		}
		expect(standing(0, "2026-12-10")).toEqual({ allowance: 3, next: 1 });
		expect(standing(3, "2026-12-10")).toEqual({ allowance: 0, next: null });
	});
});

describe("the 5 hour rule", () => {
	const item: PartLike = {
		itemId: new mongoose.Types.ObjectId(),
		kind: "item",
		quantity: 1,
	};
	const mixed: PartLike[] = [
		item,
		{ amount: 2500, kind: "credits" },
		{ amount: 15, kind: "gems" },
	];

	test("from 5 hours the whole reward is paid", () => {
		expect(payable(mixed, ADVENT_TOTAL_PLAY_SECONDS)).toEqual({
			paid: mixed,
			reduced: false,
		});
	});

	test("under 5 hours: the credits plus one consolation, nothing else", () => {
		expect(payable(mixed, ADVENT_TOTAL_PLAY_SECONDS - 1)).toEqual({
			paid: [{ amount: 2500 + ADVENT_CONSOLATION_CENTS, kind: "credits" }],
			reduced: true,
		});
		expect(payable([item], 0)).toEqual({
			paid: [{ amount: ADVENT_CONSOLATION_CENTS, kind: "credits" }],
			reduced: true,
		});
	});

	test("a credits door is never reduced", () => {
		const reward: PartLike[] = [{ amount: 1000, kind: "credits" }];
		expect(payable(reward, 0)).toEqual({ paid: reward, reduced: false });
	});
});

describe("streak", () => {
	test("intact from the first opened door through the last", () => {
		expect(streakOf([], 25)).toEqual({ from: null, intact: false });
		const all = Array.from({ length: 23 }, (_, i) => i + 3);
		expect(streakOf(all, 25)).toEqual({ from: 3, intact: true });
		expect(
			streakOf(
				all.filter((d) => d !== 17),
				25
			)
		).toEqual({ from: 3, intact: false });
		// A gap after today does not break it yet.
		expect(streakOf([3, 4, 5], 5)).toEqual({ from: 3, intact: true });
		expect(streakOf([25], 25)).toEqual({ from: 25, intact: true });
	});
});

describe("the default calendar", () => {
	const ALL_ITEMS = new Map(
		[2330, 2331, 2515, 2516, 2517, 2518].map(
			(id) => [id, new mongoose.Types.ObjectId()] as const
		)
	);

	test("25 doors, every one holds something, all within the caps", () => {
		const { missingItems, rewards } = resolvePlan(
			ADVENT_DEFAULT_PLAN,
			ALL_ITEMS
		);
		expect(missingItems).toEqual([]);
		expect(rewards).toHaveLength(ADVENT_DOORS);
		for (const { flavour, reward } of rewards) {
			expect(reward.length).toBeGreaterThan(0);
			expect(reward.length).toBeLessThanOrEqual(ADVENT_REWARD_CAPS.parts);
			expect(flavour).not.toContain("—");
			for (const part of reward) {
				if (part.kind === "item") {
					expect(part.quantity).toBeLessThanOrEqual(
						ADVENT_REWARD_CAPS.itemQuantity
					);
				} else {
					const cap =
						part.kind === "plus"
							? ADVENT_REWARD_CAPS.plusMonths
							: ADVENT_REWARD_CAPS[
									part.kind as "credits" | "gems" | "luckycoins"
								];
					expect(part.amount).toBeGreaterThan(0);
					expect(part.amount).toBeLessThanOrEqual(cap);
				}
			}
		}
	});

	test("what one player can get from all 25 doors (the stated total)", () => {
		const { rewards } = resolvePlan(ADVENT_DEFAULT_PLAN, ALL_ITEMS);
		expect(planTotals(rewards.map((r) => r.reward))).toEqual({
			credits: 31_500,
			gems: 110,
			items: 8,
			luckycoins: 80,
			plusMonths: 1,
		});
	});

	test("an item the catalogue lacks turns into credits, never into nothing", () => {
		const { missingItems, rewards } = resolvePlan(
			ADVENT_DEFAULT_PLAN,
			new Map()
		);
		expect(missingItems).toEqual([2330, 2331, 2515, 2516, 2517, 2518]);
		expect(planTotals(rewards.map((r) => r.reward))).toEqual({
			credits: 56_000,
			gems: 110,
			items: 0,
			luckycoins: 80,
			plusMonths: 1,
		});
		expect(rewards.every((r) => r.reward.length > 0)).toBe(true);
	});

	test("Sundays, St Nicholas, 12, 18, 24 and 25 hold more than an ordinary day", () => {
		const { rewards } = resolvePlan(ADVENT_DEFAULT_PLAN, ALL_ITEMS);
		const hasItem = (day: number) =>
			rewards[day - 1]?.reward.some((p) => p.kind === "item") ?? false;
		for (const day of [6, 12, 13, 18, 20, 24, 25]) {
			expect(hasItem(day)).toBe(true);
		}
		expect(hasItem(7)).toBe(false);
		// 6, 13 and 20 December 2026 are Sundays.
		for (const day of [6, 13, 20]) {
			expect(new Date(Date.UTC(2026, 11, day)).getUTCDay()).toBe(0);
		}
	});
});
