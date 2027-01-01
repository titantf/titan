// The Insights page's charts and export (#924) are made from the server's
// rows: missing days, long ranges, followers over time, hours, the CSV.
import { describe, expect, test } from "bun:test";
import type { ProfileInsightDayRow } from "@hype/contracts/profile-insights";

import {
	changeOf,
	countedDays,
	fillDays,
	followerLine,
	groupDays,
	hoursIn,
	insightsCsv,
	localHours,
	stepOf,
} from "./insight-days";
import { insightsUrl } from "./queries";

const row = (
	day: string,
	more: Partial<ProfileInsightDayRow> = {}
): ProfileInsightDayRow => ({
	comments: 0,
	day,
	followerViewers: 0,
	follows: 0,
	likes: 0,
	postViews: 0,
	profileViews: 0,
	quotes: 0,
	reposts: 0,
	shares: 0,
	unfollows: 0,
	viewers: 0,
	...more,
});

test("days the server left out are zeros", () => {
	const days = fillDays({
		days: [row("2027-02-28", { likes: 3 })],
		from: "2027-02-27",
		to: "2027-03-01",
	});
	expect(days.map((d) => [d.day, d.likes])).toEqual([
		["2027-02-27", 0],
		["2027-02-28", 3],
		["2027-03-01", 0],
	]);
	expect(countedDays(days, "2027-02-28")).toHaveLength(2);
	expect(countedDays(days, null)).toHaveLength(3);
});

test("long ranges are drawn as weeks, then months", () => {
	expect([stepOf(90), stepOf(200), stepOf(800)]).toEqual([
		"day",
		"week",
		"month",
	]);
	const days = fillDays({
		days: [row("2027-01-01", { likes: 1 }), row("2027-01-08", { likes: 2 })],
		from: "2027-01-01",
		to: "2027-02-02",
	});
	const weeks = groupDays(days, "week");
	expect(weeks).toHaveLength(5);
	expect(weeks.slice(0, 2).map((d) => [d.day, d.likes])).toEqual([
		["2027-01-01", 1],
		["2027-01-08", 2],
	]);
	expect(groupDays(days, "month").map((d) => [d.day, d.likes])).toEqual([
		["2027-01-01", 3],
		["2027-02-01", 0],
	]);
	// The days themselves stay as they were.
	expect(days[0]?.likes).toBe(1);
});

test("followers are worked back from how many there are now", () => {
	const line = followerLine(
		[
			row("2027-03-01", { follows: 2 }),
			row("2027-03-02", { follows: 1, unfollows: 2 }),
			row("2027-03-03"),
		],
		10
	);
	expect(line.map((point) => point.total)).toEqual([11, 10, 10]);
});

test("hours move to the reader's clock", () => {
	const hours = Array.from({ length: 24 }, (_, hour) => (hour === 23 ? 5 : 0));
	expect(localHours(hours, 120).indexOf(5)).toBe(1);
	expect(localHours(hours, -300).indexOf(5)).toBe(18);
});

test("the reader's clock is the one of their zone", () => {
	const hours = Array.from({ length: 24 }, (_, hour) => (hour === 23 ? 5 : 0));
	const winter = Date.parse("2026-12-20T00:00:00Z");
	const summer = Date.parse("2026-07-01T00:00:00Z");
	expect(hoursIn("Asia/Singapore", hours, winter).indexOf(5)).toBe(7);
	expect(hoursIn("America/New_York", hours, winter).indexOf(5)).toBe(18);
	expect(hoursIn("America/New_York", hours, summer).indexOf(5)).toBe(19);
	expect(hoursIn("UTC", hours, winter)).toEqual(hours);
});

describe("the change against the range before", () => {
	test("percent, or the difference where that says nothing", () => {
		expect(changeOf("views", { previous: 100, value: 150 })).toEqual({
			text: "+50%",
			up: true,
		});
		expect(changeOf("views", { previous: 0, value: 4 })).toEqual({
			text: "+4",
			up: true,
		});
		expect(changeOf("netFollowers", { previous: 2, value: -1 })).toEqual({
			text: "-3",
			up: false,
		});
		expect(changeOf("views", { previous: null, value: 4 })).toBeNull();
	});
});

test("the export leaves days blank that were not counted yet", () => {
	const [head, before, after] = insightsCsv({
		days: [row("2026-12-23", { likes: 1, postViews: 4, profileViews: 2 })],
		from: "2026-12-17",
		to: "2026-12-23",
	})
		.split("\r\n")
		.filter((_, index) => index === 0 || index === 1 || index === 7);
	expect(head?.startsWith("Day (UTC),Post views,Profile views")).toBe(true);
	expect(before).toBe("2026-12-17,,,,,0,0,0,0,,0,");
	expect(after).toBe("2026-12-23,4,2,0,0,1,0,0,0,0,0,0");
});

test("the address keeps the rest and drops what is empty", () => {
	expect(insightsUrl({ post: "abc" }, "?range=7d")).toBe(
		"/insights?range=7d&post=abc"
	);
	expect(insightsUrl({ post: null }, "?post=abc")).toBe("/insights");
});
