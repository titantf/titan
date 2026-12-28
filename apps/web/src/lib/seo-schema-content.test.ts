import { describe, expect, mock, test } from "bun:test";

// lib/seo reads the site origin from the env at load; tests have no varlock.
mock.module("@/env", () => ({
	ENV: { NEXT_PUBLIC_APP_URL: "https://titan.tf" },
}));

const {
	battlepassDescription,
	dateRange,
	eventDescription,
	firstText,
	isoOrUndefined,
	listOf,
	seoDate,
} = await import("./seo-schema-content");

describe("seoDate", () => {
	test("formats a UTC day and refuses an empty or bad date", () => {
		expect(seoDate("2026-12-20T23:30:00.000Z")).toBe("20 Dec 2026");
		expect(seoDate("")).toBeNull();
		expect(seoDate("not a date")).toBeNull();
		expect(isoOrUndefined("")).toBeUndefined();
		expect(isoOrUndefined("2026-01-01T00:00:00.000Z")).toBe(
			"2026-01-01T00:00:00.000Z"
		);
	});
});

describe("dateRange", () => {
	test("joins two days, collapses one day and keeps a lone date", () => {
		expect(dateRange("2026-12-01T00:00:00Z", "2027-02-28T00:00:00Z")).toBe(
			"1 Dec 2026 to 28 Feb 2027"
		);
		expect(dateRange("2026-12-01T10:00:00Z", "2026-12-01T12:00:00Z")).toBe(
			"1 Dec 2026"
		);
		expect(dateRange(null, "2026-12-01T00:00:00Z")).toBe("1 Dec 2026");
		expect(dateRange(null, null)).toBeNull();
	});
});

describe("firstText", () => {
	test("skips empty candidates and cuts long text", () => {
		expect(firstText("", null, "  ", "Real words")).toBe("Real words");
		expect(firstText("word ".repeat(80)).length).toBeLessThanOrEqual(160);
		expect(firstText(undefined)).toBe("");
	});
});

describe("listOf", () => {
	test("reads like a sentence", () => {
		expect(listOf([])).toBe("");
		expect(listOf(["A"])).toBe("A");
		expect(listOf(["A", "B", "C"])).toBe("A, B and C");
	});
});

describe("battlepassDescription", () => {
	test("names the pass, its dates, tiers, rewards and rarest rewards", () => {
		expect(
			battlepassDescription({
				endsAt: "2027-02-28T00:00:00Z",
				name: "Winter Pass",
				rewards: 120,
				startsAt: "2026-12-01T00:00:00Z",
				tiers: 50,
				top: ["Golden Frying Pan", "Australium Rocket Launcher"],
			})
		).toBe(
			"Winter Pass battle pass, 1 Dec 2026 to 28 Feb 2027: 50 tiers and 120 rewards, among them Golden Frying Pan and Australium Rocket Launcher."
		);
	});
	test("leaves out rewards a pass does not list", () => {
		expect(
			battlepassDescription({
				endsAt: "",
				name: "Old Pass",
				rewards: 0,
				startsAt: "",
				tiers: 1,
				top: [],
			})
		).toBe("Old Pass battle pass: 1 tier.");
	});
});

describe("eventDescription", () => {
	test("leads with the day and the host", () => {
		expect(
			eventDescription({
				host: "Medic",
				startAt: "2026-12-20T18:00:00Z",
				text: "Bring your Ubersaw.",
			})
		).toBe("20 Dec 2026, hosted by Medic. Bring your Ubersaw.");
	});

	test("a whole day is the one date its maker chose", () => {
		// 31 December, a whole day, planned in Singapore.
		expect(
			eventDescription({
				allDay: true,
				endsAt: "2026-12-31T16:00:00Z",
				startAt: "2026-12-30T16:00:00Z",
				text: "Fireworks.",
			})
		).toBe("31 Dec 2026. Fireworks.");
	});
});
