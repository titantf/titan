// What each notification switch covers, and quiet hours (no database). The
// routes: push.test.ts.
import { describe, expect, test } from "bun:test";

import {
	deliveryDecision,
	isQuietTime,
	localMinuteOfDay,
	resolvePrefs,
	switchCategoryOf,
} from "./prefs";

const at = (iso: string) => new Date(iso);
const NOON = at("2026-01-01T12:00:00Z");
const OFFER = { category: "trading", type: "trade.received" };
const WIN = { category: "casino", type: "casino.win" };

describe("notification switches", () => {
	test("likes obey the Activity switch, party invites the Team switch", () => {
		const switchOf = (category: string, type: string) =>
			switchCategoryOf({ category, type });
		expect(switchOf("forum", "forum.reaction")).toBe("activity");
		expect(switchOf("forum", "forum.award")).toBe("activity");
		expect(switchOf("activity", "social.award")).toBe("activity");
		expect(switchOf("activity", "party.invite")).toBe("team");
		expect(switchOf("trading", "trade.received")).toBe("trading");
		expect(switchOf("nope", "x")).toBe("system");
	});

	test("with every default, likes stay off and rewards arrive", () => {
		const allowed = (category: string, type: string) =>
			deliveryDecision(null, { category, type }, NOON).allowed;
		expect(allowed("activity", "social.like")).toBe(false);
		expect(allowed("forum", "forum.reaction")).toBe(false);
		expect(allowed("activity", "social.follow")).toBe(false);
		expect(allowed("activity", "party.invite")).toBe(true);
		expect(allowed("activity", "achievement.tier")).toBe(true);
		expect(allowed("activity", "medal.earned")).toBe(true);
		expect(allowed("activity", "season.reward")).toBe(true);
		expect(allowed("activity", "title.awarded")).toBe(true);
	});

	test("what a player asked for one by one has its own switch", () => {
		const off = { notificationPrefs: { activity: false } };
		for (const type of [
			"event.starting_soon",
			"event.storm_soon",
			"server.seeding",
			"servers.interested",
		]) {
			const row = { category: "activity", type };
			expect(deliveryDecision(off, row, NOON)).toEqual({ allowed: true });
		}
	});

	test("a switched-off category is not delivered", () => {
		expect(deliveryDecision(null, OFFER, NOON)).toEqual({ allowed: true });
		expect(
			deliveryDecision(
				{ notificationPrefs: { categories: { trading: false } } },
				OFFER,
				NOON
			)
		).toEqual({ allowed: false, reason: "category" });
	});
});

describe("quiet hours", () => {
	test("wrap past midnight in the player's time zone", () => {
		const quiet = {
			notificationPrefs: {
				quietHours: { enabled: true, end: 480, start: 1320 },
			},
			settings: { timezone: "Europe/Berlin" },
		};
		// 22:30 Berlin (21:30Z) → quiet; 07:59 Berlin → quiet; 08:00 Berlin → not.
		expect(deliveryDecision(quiet, WIN, at("2026-01-01T21:30:00Z"))).toEqual({
			allowed: false,
			reason: "quiet_hours",
		});
		expect(
			deliveryDecision(quiet, WIN, at("2026-01-02T06:59:00Z")).allowed
		).toBe(false);
		expect(
			deliveryDecision(quiet, WIN, at("2026-01-02T07:00:00Z")).allowed
		).toBe(true);
	});

	test("a window in one day; its own zone overrides the profile's", () => {
		const prefs = resolvePrefs({
			quietHours: {
				enabled: true,
				end: 14 * 60,
				start: 13 * 60,
				timezone: "UTC",
			},
		});
		expect(isQuietTime(prefs, at("2026-01-01T13:30:00Z"), "Asia/Tokyo")).toBe(
			true
		);
		expect(isQuietTime(prefs, at("2026-01-01T14:00:00Z"), "Asia/Tokyo")).toBe(
			false
		);
		expect(localMinuteOfDay(at("2026-01-01T00:00:00Z"), "Not/AZone")).toBe(0);
	});
});
