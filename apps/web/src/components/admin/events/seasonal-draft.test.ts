/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import {
	type StaffSeasonalEvent,
	seasonalEventInputSchema,
} from "@hype/contracts/seasonal-events";

import {
	daysAfter,
	seasonalDraftErrors,
	seasonalDraftOf,
	seasonalInputOf,
	withLinkRow,
} from "./seasonal-draft";

const EVENT: StaffSeasonalEvent = {
	banner: "/landing/celebrations.webp",
	endsAt: "2027-02-28T15:59:00.000Z",
	id: "a".repeat(24),
	kind: "smissmas",
	links: [{ href: "/advent", label: "Advent calendar" }],
	published: true,
	rewards: ["A hat", "A scarf"],
	startsAt: "2026-12-01T00:00:00.000Z",
	status: "current",
	summary: "Snow on the site.",
	title: "Smissmas 2026",
	version: "2026-11-20T08:00:00.000Z",
};

describe("seasonal event form", () => {
	test("an event saved without changes stays the same", () => {
		const { id: _id, status: _status, version: _version, ...body } = EVENT;
		for (const zone of ["UTC", "Asia/Singapore", "America/New_York"]) {
			const input = seasonalInputOf(seasonalDraftOf(EVENT, zone), EVENT);
			expect(input).toEqual(body);
			expect(seasonalEventInputSchema.safeParse(input).success).toBe(true);
		}
	});

	test("dates are typed in the form's zone and sent as UTC instants", () => {
		const draft = seasonalDraftOf(EVENT, "Asia/Singapore");
		expect(draft).toMatchObject({
			endsAt: "2027-02-28T23:59",
			startsAt: "2026-12-01T08:00",
			zone: "Asia/Singapore",
		});
		const moved = { ...draft, endsAt: "2027-03-01T08:00" };
		expect(seasonalInputOf(moved, EVENT)).toMatchObject({
			endsAt: "2027-03-01T00:00:00.000Z",
			startsAt: EVENT.startsAt,
		});
	});

	test("blank lines and untouched link rows are left out", () => {
		const draft = seasonalDraftOf(EVENT);
		const input = seasonalInputOf({
			...draft,
			links: withLinkRow(draft.links),
			rewards: "A hat\n\n  A scarf  \n",
		});
		expect(input?.rewards).toEqual(["A hat", "A scarf"]);
		expect(input?.links).toEqual(EVENT.links);
	});

	test("a new event has no dates, so nothing to send", () => {
		expect(seasonalInputOf(seasonalDraftOf())).toBeNull();
	});

	test("link rows keep keys of their own", () => {
		const rows = withLinkRow(withLinkRow([]));
		expect(rows.map((row) => row.key)).toEqual([0, 1]);
	});

	test("names what is wrong with a field", () => {
		const good = seasonalDraftOf(EVENT);
		expect(Object.values(seasonalDraftErrors(good)).every((e) => !e)).toBe(
			true
		);
		const bad = seasonalDraftErrors({
			...good,
			banner: "http://example.com/a.png",
			endsAt: good.startsAt,
			links: [{ href: "", key: 0, label: "Nowhere" }],
			rewards: "x".repeat(201),
			title: "  ",
		});
		expect(bad.banner).toContain("https");
		expect(bad.endsAt).toContain("after it starts");
		expect(bad.links).toContain("address");
		expect(bad.rewards).toContain("200");
		expect(bad.title).toContain("required");
		expect(bad.summary).toBeNull();
	});

	test("the end can be set from the start", () => {
		expect(daysAfter("2027-02-06T00:00", 15)).toBe("2027-02-21T00:00");
		expect(daysAfter("", 7)).toBe("");
		// Summer time starts in New York in this week: midnight stays midnight.
		const startsAt = "2027-03-10T00:00";
		const week = { endsAt: daysAfter(startsAt, 7), startsAt };
		const draft = seasonalDraftOf(EVENT, "America/New_York");
		expect(seasonalInputOf({ ...draft, ...week })).toMatchObject({
			endsAt: "2027-03-17T04:00:00.000Z",
			startsAt: "2027-03-10T05:00:00.000Z",
		});
	});
});
