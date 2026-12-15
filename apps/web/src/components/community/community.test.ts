/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	boostBannerText,
	clampPercent,
	formatCompact,
	freshlyReached,
	laggingTrack,
	meterMax,
	meterPosition,
	nextMilestone,
	nextMilestoneText,
	passTime,
	percentOf,
	qualifyThreshold,
	seasonQualifyText,
	shownPercent,
	weeklyQualifyText,
} from "./logic";
import type { CommunityMilestone } from "./types";

const SIGN_IN_RE = /^Sign in/;

const YOU_QUALIFY_RE = /^You qualify/;

const ms = (
	percent: number,
	reached: boolean,
	extra: Partial<CommunityMilestone> = {}
): CommunityMilestone => ({
	kind: "credits",
	paidToYou: false,
	percent,
	reached,
	reward: `${percent} reward`,
	...extra,
});

describe("formatCompact", () => {
	test("small numbers stay whole with commas", () => {
		expect(formatCompact(0)).toBe("0");
		expect(formatCompact(1284)).toBe("1,284");
		expect(formatCompact(9999)).toBe("9,999");
	});
	test("thousands, millions, billions", () => {
		expect(formatCompact(12_400)).toBe("12.4K");
		expect(formatCompact(31_200_000)).toBe("31.2M");
		expect(formatCompact(50_000_000)).toBe("50M");
		expect(formatCompact(2_500_000_000)).toBe("2.5B");
		// Three digits keep one decimal too (the shared rule).
		expect(formatCompact(999_999)).toBe("999.9K");
		expect(formatCompact(150_400_000)).toBe("150.4M");
	});
	test("rounds down so a total never reads as the goal early", () => {
		expect(formatCompact(49_960_000)).toBe("49.9M");
		expect(formatCompact(1_099_999)).toBe("1M");
	});
	test("bad input", () => {
		expect(formatCompact(Number.NaN)).toBe("0");
		expect(formatCompact(-12_400)).toBe("-12.4K");
	});
});

describe("percent clamping", () => {
	test("percentOf is unclamped and safe", () => {
		expect(percentOf(31_200_000, 50_000_000)).toBeCloseTo(62.4);
		expect(percentOf(80, 50)).toBe(160);
		expect(percentOf(5, 0)).toBe(0);
		expect(percentOf(-5, 10)).toBe(0);
	});
	test("clamps to 0 and the meter's end", () => {
		expect(clampPercent(-3)).toBe(0);
		expect(clampPercent(Number.NaN)).toBe(0);
		expect(clampPercent(62)).toBe(62);
		expect(clampPercent(130)).toBe(100);
	});
	test("stretch: the meter runs past 100", () => {
		expect(clampPercent(130, 150)).toBe(130);
		expect(clampPercent(170, 150)).toBe(150);
		expect(meterMax([ms(50, true), ms(100, false), ms(150, false)])).toBe(150);
		expect(meterMax([ms(20, true), ms(125, false)])).toBe(125);
		expect(meterMax([ms(50, false)])).toBe(100);
		expect(meterPosition(75, 150)).toBe(50);
		expect(meterPosition(100, 125)).toBe(80);
		expect(meterPosition(400, 150)).toBe(100);
	});
	test("shown percent rounds down", () => {
		expect(shownPercent(99.6)).toBe(99);
		expect(shownPercent(162.2)).toBe(162);
		expect(shownPercent(-1)).toBe(0);
	});
});

describe("next milestone", () => {
	test("the lowest not reached, in any order", () => {
		const list = [ms(150, false), ms(50, true), ms(100, false)];
		expect(nextMilestone(list)?.percent).toBe(100);
		expect(nextMilestoneText(list)).toBe("100%, 100 reward");
	});
	test("null once all are reached", () => {
		expect(nextMilestone([ms(50, true), ms(100, true)])).toBeNull();
		expect(nextMilestoneText([ms(50, true)])).toBe("All milestones reached");
	});
	test("freshly reached since the last look", () => {
		const list = [ms(20, true), ms(40, true), ms(60, true), ms(80, false)];
		expect(freshlyReached(new Set([20]), list).map((m) => m.percent)).toEqual([
			40, 60,
		]);
		expect(freshlyReached(new Set([20, 40, 60]), list)).toEqual([]);
	});
});

describe("qualify text", () => {
	test("weekly", () => {
		expect(
			weeklyQualifyText({ needed: 1200, qualifies: false }, "damage")
		).toBe("Add 1,200 more damage to qualify");
		expect(weeklyQualifyText({ needed: 0, qualifies: true }, "damage")).toMatch(
			YOU_QUALIFY_RE
		);
		expect(weeklyQualifyText(null, "damage")).toMatch(SIGN_IN_RE);
	});
	test("weekly threshold is max(1, 0.1% of the goal)", () => {
		expect(qualifyThreshold(50_000_000)).toBe(50_000);
		expect(qualifyThreshold(300)).toBe(1);
		expect(qualifyThreshold(0)).toBe(1);
	});
	test("season", () => {
		expect(
			seasonQualifyText({ contributed: true, hours: 0.5, qualifies: false })
		).toBe("Play 1.5 hours more this season to qualify");
		expect(
			seasonQualifyText({ contributed: false, hours: 1, qualifies: false })
		).toBe("Play 1 hour more and help any track to qualify");
		expect(
			seasonQualifyText({ contributed: false, hours: 3, qualifies: false })
		).toBe("Help any track to qualify");
		expect(
			seasonQualifyText({ contributed: true, hours: 3, qualifies: true })
		).toMatch(YOU_QUALIFY_RE);
	});
	test("no em dashes in copy", () => {
		const lines = [
			weeklyQualifyText({ needed: 5, qualifies: false }, "kills"),
			weeklyQualifyText(null, "kills"),
			seasonQualifyText(null),
			boostBannerText(
				"2026-12-01T00:00:00Z",
				Date.parse("2026-11-29T17:00:00Z")
			),
		];
		for (const l of lines) {
			expect(l ?? "").not.toContain(String.fromCharCode(0x20_14));
		}
	});
});

describe("boost banner and tracks", () => {
	test("hours left, then minutes, then gone", () => {
		const now = Date.parse("2026-11-29T17:00:00Z");
		expect(boostBannerText("2026-12-01T00:00:00Z", now)).toBe(
			"Double XP for everyone, 31h left"
		);
		expect(boostBannerText("2026-11-29T17:45:00Z", now)).toBe(
			"Double XP for everyone, 45m left"
		);
		expect(boostBannerText("2026-11-29T16:00:00Z", now)).toBeNull();
		expect(boostBannerText(null, now)).toBeNull();
	});
	test("the lagging track", () => {
		const t = (id: string, current: number) => ({
			current,
			goal: 100,
			id,
			label: id,
			unit: "x",
		});
		expect(laggingTrack([t("a", 80), t("b", 75), t("c", 37)])?.id).toBe("c");
		expect(laggingTrack([t("a", 60), t("b", 62), t("c", 58)])).toBeNull();
	});
	test("stamp timing follows the fill", () => {
		expect(passTime(0, 1800)).toBe(0);
		expect(passTime(1, 1800)).toBe(1800);
		expect(passTime(0.5, 1800)).toBeLessThan(900);
	});
});
