import { describe, expect, test } from "bun:test";

import {
	deeperLegendPhase,
	LEGEND_ORDER_CODES,
	legendHealthPercent,
	legendKillChunk,
	legendNextTier,
	legendOrderCodes,
	legendOrderDay,
	legendOrderDayEnd,
	legendOrderEndText,
	legendOrderIsLate,
	legendPhaseAt,
	legendPlayDamage,
	legendTierOf,
	legendVoteResult,
	legendVoteWinner,
	legendWaveHeal,
} from "./legends-fight";

const ARMOUR = { modifier: null, phase: "armour" } as const;

describe("phases", () => {
	test("by the bar left, never going back", () => {
		expect(legendPhaseAt(5_000_000, 5_000_000)).toBe("armour");
		expect(legendPhaseAt(3_000_001, 5_000_000)).toBe("armour");
		expect(legendPhaseAt(2_999_999, 5_000_000)).toBe("weakPoint");
		expect(legendPhaseAt(1_249_999, 5_000_000)).toBe("lastStand");
		expect(legendPhaseAt(0, 5_000_000)).toBe("lastStand");
		expect(deeperLegendPhase("lastStand", "armour")).toBe("lastStand");
		expect(deeperLegendPhase("armour", "weakPoint")).toBe("weakPoint");
	});
});

describe("damage", () => {
	test("armour takes a fifth off everything but the weak point", () => {
		expect(legendPlayDamage("kill", 4, "medic", ARMOUR)).toBe(80);
		// the medic's weak point (critical kills) keeps its ×2
		const weak = legendPlayDamage("kill_crit", 1, "medic", {
			modifier: null,
			phase: "weakPoint",
		});
		expect(legendPlayDamage("kill_crit", 1, "medic", ARMOUR) * 1.5).toBe(weak);
		expect(legendPlayDamage("ignite", 3, "medic", ARMOUR)).toBe(0);
	});

	test("Rally adds a quarter; Bounty and the last stand grow the kill chunk", () => {
		expect(
			legendPlayDamage("kill", 4, "medic", {
				modifier: "rally",
				phase: "lastStand",
			})
		).toBe(125);
		expect(legendKillChunk(5_000_000, ARMOUR)).toBe(10_000);
		expect(
			legendKillChunk(5_000_000, { modifier: "bounty", phase: "lastStand" })
		).toBe(60_000);
		expect(legendWaveHeal(5_000_000, 0.02, "weakPoint")).toBe(100_000);
		expect(legendWaveHeal(5_000_000, 0.02, "lastStand")).toBe(200_000);
	});
});

describe("orders", () => {
	test("the robot order and two different ones, fixed per legend and day", () => {
		for (let day = 0; day < 30; day += 1) {
			const codes = legendOrderCodes("legend-a", day);
			expect(codes).toHaveLength(3);
			expect(codes[0]).toBe("robot");
			expect(new Set(codes).size).toBe(3);
			for (const code of codes) {
				expect(LEGEND_ORDER_CODES).toContain(code);
			}
			expect(legendOrderCodes("legend-a", day)).toEqual(codes);
		}
	});

	test("days count from the launch", () => {
		const launch = new Date("2026-12-18T12:00:00Z");
		expect(legendOrderDay(launch, new Date("2026-12-18T11:00:00Z"))).toBe(0);
		expect(legendOrderDay(launch, new Date("2026-12-19T11:59:59Z"))).toBe(0);
		expect(legendOrderDay(launch, new Date("2026-12-19T12:00:00Z"))).toBe(1);
	});

	test("an order made over 6 hours into its day is late; the day's end is told in UTC", () => {
		const launch = new Date("2026-12-20T00:00:00.000Z");
		const endsAt = legendOrderDayEnd(launch, 1);
		expect(legendOrderEndText(endsAt)).toBe("00:00 UTC");
		expect(legendOrderEndText(endsAt.toISOString())).toBe("00:00 UTC");
		const late = (time: string) =>
			legendOrderIsLate(new Date(`2026-12-21T${time}Z`), endsAt);
		expect(late("00:00:00")).toBe(false);
		expect(late("06:00:00")).toBe(false);
		expect(late("06:00:01")).toBe(true);
	});
});

describe("vote and tiers", () => {
	test("most votes win; a tie or no votes is Rally", () => {
		expect(legendVoteWinner({ bounty: 3, rally: 2 })).toBe("bounty");
		expect(legendVoteWinner({ bounty: 2, rally: 2 })).toBe("rally");
		expect(legendVoteWinner({})).toBe("rally");
	});

	test("the vote's news reads right for a win, a tie and no votes", () => {
		expect(legendVoteResult({ bounty: 2, rally: 1 })).toEqual({
			headline: "Bounty wins the vote",
			result: "Bounty (2 of 3 votes).",
			winner: "bounty",
		});
		expect(legendVoteResult({ bounty: 0, rally: 1 }).result).toBe(
			"Rally (1 of 1 vote)."
		);
		expect(legendVoteResult({ bounty: 2, rally: 2 })).toEqual({
			headline: "Rally takes a tied vote",
			result: "Rally takes the 2 to 2 tie.",
			winner: "rally",
		});
		expect(legendVoteResult({ bounty: 0, rally: 0 })).toEqual({
			headline: "Rally holds, with no votes",
			result: "nobody voted, so Rally holds.",
			winner: "rally",
		});
	});

	test("the highest tier reached", () => {
		expect(legendTierOf(999)).toBeNull();
		expect(legendTierOf(1000)?.id).toBe("bronze");
		expect(legendTierOf(49_999)?.id).toBe("silver");
		expect(legendTierOf(150_000)?.id).toBe("australium");
	});

	test("the next tier and the damage still to deal", () => {
		expect(legendNextTier(0)?.tier.id).toBe("bronze");
		expect(legendNextTier(0)?.toGo).toBe(1000);
		expect(legendNextTier(12_000)?.tier.id).toBe("gold");
		expect(legendNextTier(12_000)?.toGo).toBe(38_000);
		expect(legendNextTier(-5)?.toGo).toBe(1000);
		expect(legendNextTier(150_000)).toBeNull();
	});

	test("the share of the pool left, to one decimal and clamped", () => {
		expect(legendHealthPercent(1_488_362, 5_000_000)).toBe(29.8);
		expect(legendHealthPercent(-5, 100)).toBe(0);
		expect(legendHealthPercent(500, 100)).toBe(100);
		expect(legendHealthPercent(5, 0)).toBe(0);
	});
});
