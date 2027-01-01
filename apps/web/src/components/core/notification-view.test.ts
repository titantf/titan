import { expect, test } from "bun:test";
import type { CoreNotification } from "@/components/core/types";
import { groupByDay } from "./notification-view";

const at = (createdAt: string): CoreNotification => ({
	actor: null,
	category: "activity",
	createdAt,
	href: "/activity/1",
	id: createdAt,
	message: "",
	read: true,
	title: "New Like",
	type: "post.like",
	viewed: true,
});

// The server's page and the first render in the browser both use UTC days, so
// they match whatever time zone the viewer is in.
test("UTC days split at midnight UTC in every time zone", () => {
	const groups = groupByDay(
		[
			at("2026-12-26T00:00:00.000Z"),
			at("2026-12-25T23:59:59.000Z"),
			at("2026-12-25T00:00:00.000Z"),
			at("2026-12-20T00:00:00.000Z"),
			at("2026-12-01T00:00:00.000Z"),
			at("2026-11-30T23:59:59.000Z"),
		],
		null,
		new Date("2026-12-26T07:00:00.000Z")
	);
	expect(groups.map((g) => [g.label, g.items.length])).toEqual([
		["Today", 1],
		["Yesterday", 2],
		["This week", 1],
		["December 2026", 1],
		["November 2026", 1],
	]);
});

test.each([
	["Asia/Singapore", "2026-12-25T16:00:00.000Z"],
	["America/New_York", "2026-12-26T05:00:00.000Z"],
])("in %s the days split at its midnight", (zone, midnight) => {
	const before = new Date(Date.parse(midnight) - 1).toISOString();
	const groups = groupByDay(
		[at(midnight), at(before)],
		zone,
		new Date("2026-12-26T07:00:00.000Z")
	);
	expect(groups.map((g) => g.label)).toEqual(["Today", "Yesterday"]);
});

test("the day the clocks change is a whole one", () => {
	// New York, 8 March 2026: 23 hours long, seen on the day after.
	const groups = groupByDay(
		[
			at("2026-03-09T04:00:00.000Z"),
			at("2026-03-08T05:00:00.000Z"),
			at("2026-03-08T04:59:59.000Z"),
		],
		"America/New_York",
		new Date("2026-03-09T16:00:00.000Z")
	);
	expect(groups.map((g) => g.label)).toEqual([
		"Today",
		"Yesterday",
		"This week",
	]);
});
