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
	test("likes obey the Activity switch, invites and messages the Team switch", () => {
		const switchOf = (category: string, type: string) =>
			switchCategoryOf({ category, type });
		expect(switchOf("forum", "forum.reaction")).toBe("activity");
		expect(switchOf("forum", "forum.award")).toBe("activity");
		expect(switchOf("activity", "social.award")).toBe("activity");
		expect(switchOf("activity", "party.invite")).toBe("team");
		expect(switchOf("activity", "social.message")).toBe("team");
		expect(switchOf("activity", "tournament.won")).toBe("items");
		expect(switchOf("trading", "trade.received")).toBe("trading");
		expect(switchOf("nope", "x")).toBe("system");
	});

	test("what is stored as support or system obeys the switch that names it (#6678)", () => {
		const switchOf = (category: string, type: string) =>
			switchCategoryOf({ category, type });
		expect(switchOf("support", "support.ticket.reply")).toBe("support");
		expect(switchOf("support", "ban-appeal.reply")).toBe("support");
		for (const type of [
			"admin.balance",
			"balance.suggestion",
			"emote.approved",
			"event.approved",
			"vote.accepted",
			"workshop.accepted",
		]) {
			expect(switchOf("support", type)).toBe("system");
		}
		expect(switchOf("support", "referral.reward")).toBe("items");
		expect(switchOf("system", "legends.loot")).toBe("items");
		expect(switchOf("system", "casino.giveaway.won")).toBe("items");
		for (const type of [
			"exchange.delivered",
			"gempack.delivered",
			"giftcard.issued",
			"plus.renewed",
		]) {
			expect(switchOf("system", type)).toBe("store");
		}
		// An invoice, and a category that says it already.
		expect(switchOf("system", "support.invoice.due")).toBe("system");
		expect(switchOf("items", "plus.chest")).toBe("items");

		const noReplies = { notificationPrefs: { categories: { support: false } } };
		expect(
			deliveryDecision(
				noReplies,
				{ category: "support", type: "workshop.accepted" },
				NOON
			).allowed
		).toBe(true);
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
		expect(allowed("activity", "social.temperature_of_love")).toBe(true);
		expect(allowed("activity", "title.awarded")).toBe(true);
	});

	test("with every default, what a player waits for arrives (#4367, #4368)", () => {
		for (const type of [
			"event.tug_reward",
			"social.friend_accept",
			"social.friend_request",
			"social.group_invite",
			"social.group_mention",
			"social.group_message",
			"social.message",
			"tournament.advanced",
			"tournament.cancelled",
			"tournament.out",
			"tournament.reward",
			"tournament.won",
		]) {
			const row = { category: "activity", type };
			expect(deliveryDecision(null, row, NOON)).toEqual({ allowed: true });
		}
	});

	test("what a player asked for one by one has its own switch", () => {
		const off = { notificationPrefs: { activity: false } };
		for (const type of [
			"event.starting_soon",
			"event.storm_soon",
			"server.seeding",
			"servers.interested",
			"wishlist.back",
			"wishlist.sale",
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

	test("a window in one day; the profile's zone overrides the one the phone stored", () => {
		const prefs = resolvePrefs({
			quietHours: {
				enabled: true,
				end: 14 * 60,
				start: 13 * 60,
				timezone: "Europe/Berlin",
			},
		});
		// 13:30 in Tokyo is 04:30Z, in Berlin 12:30Z.
		const tokyo = at("2026-01-01T04:30:00Z");
		const berlin = at("2026-01-01T12:30:00Z");
		expect(isQuietTime(prefs, tokyo, "Asia/Tokyo")).toBe(true);
		expect(isQuietTime(prefs, berlin, "Asia/Tokyo")).toBe(false);
		// Without a zone on the profile, the phone's counts.
		expect(isQuietTime(prefs, berlin, "")).toBe(true);
		expect(isQuietTime(prefs, tokyo, null)).toBe(false);
		expect(localMinuteOfDay(at("2026-01-01T00:00:00Z"), "Not/AZone")).toBe(0);
	});
});
