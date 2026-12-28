/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { SeasonalEvent } from "@hype/contracts/seasonal-events";
import {
	defaultSantaSchedule,
	type SantaEventView,
	type SantaStage,
} from "@hype/contracts/secret-santa";
import { renderToStaticMarkup } from "react-dom/server";

import {
	SeasonalEventsView,
	SeasonComingUp,
	SeasonOnNow,
} from "./seasonal-events";

const NOW = Date.parse("2026-12-22T12:00:00.000Z");

const event = (patch: Partial<SeasonalEvent>): SeasonalEvent => ({
	banner: "/landing/celebrations.webp",
	endsAt: "2027-02-28T15:59:00.000Z",
	id: "a".repeat(24),
	kind: "smissmas",
	links: [],
	rewards: [],
	startsAt: "2026-12-01T00:00:00.000Z",
	status: "current",
	summary: "Snow on the site.",
	title: "Smissmas 2026",
	...patch,
});

const render = (events: SeasonalEvent[]) =>
	renderToStaticMarkup(<SeasonalEventsView events={events} now={NOW} />);

describe("SeasonalEventsView", () => {
	test("shows dates, time left, rewards and links of an event", () => {
		const html = render([
			event({
				links: [
					{ href: "/advent", label: "Advent calendar" },
					{ href: "https://example.com/post", label: "The post" },
				],
				rewards: ["1 year of Titan+"],
			}),
		]);
		expect(html).toContain("On now");
		expect(html).toContain("1 December 2026 to 28 February 2027");
		expect(html).toContain("Ends in 68 days");
		expect(html).toContain("1 year of Titan+");
		expect(html).toContain('href="/advent"');
		expect(html).toContain("celebrations.webp");
		// Only the address of another site opens a new tab.
		expect(html.match(/target="_blank"/g)).toHaveLength(1);
	});

	test("sections follow the status, and an empty one is left out", () => {
		const html = render([
			event({ id: "b".repeat(24), status: "past", title: "Long ago" }),
			event({
				id: "c".repeat(24),
				startsAt: "2027-01-01T00:00:00.000Z",
				status: "upcoming",
				title: "Next year",
			}),
		]);
		expect(html).not.toContain("On now");
		expect(html).toContain("Starts in 9 days");
		expect(html.indexOf("Next year")).toBeLessThan(html.indexOf("Past events"));
		expect(html.indexOf("Past events")).toBeLessThan(html.indexOf("Long ago"));
	});

	test("a past Smissmas still links its pages, out of the menu by then (#1334)", () => {
		const html = render([
			event({
				links: [
					{ href: "/advent", label: "Advent calendar" },
					{ href: "/secret-santa", label: "Secret Santa" },
				],
				status: "past",
			}),
		]);
		expect(html).toContain('href="/advent"');
		expect(html).toContain('href="/secret-santa"');
	});

	test("Lunar New Year without a picture draws the red packet", () => {
		const html = render([event({ banner: "", kind: "lunar-new-year" })]);
		expect(html).toContain('viewBox="0 0 120 160"');
	});

	test("says so when there are no events", () => {
		expect(render([])).toContain("No seasonal events yet");
	});
});

describe("SeasonOnNow, at the top of /events (#1892)", () => {
	const santa = (stage: SantaStage): SantaEventView => ({
		cancelReason: null,
		id: "d".repeat(24),
		joinedCount: 18,
		minItemValueCents: 0,
		schedule: defaultSantaSchedule(2026),
		stage,
		year: 2026,
	});
	const smissmas = event({
		links: [{ href: "/secret-santa", label: "Secret Santa" }],
	});
	const top = (events: SeasonalEvent[], stage: SantaStage = "join") =>
		renderToStaticMarkup(
			<SeasonOnNow events={events} now={NOW} santa={santa(stage)} />
		);

	test("shows only what is on now", () => {
		const html = top([
			smissmas,
			event({ id: "b".repeat(24), status: "past", title: "Long ago" }),
		]);
		expect(html).toContain("Smissmas 2026");
		expect(html).toContain("Ends in 68 days");
		expect(html).not.toContain("Long ago");
	});

	test("is nothing when no season is on", () => {
		expect(top([event({ status: "past" })])).toBe("");
		expect(top([])).toBe("");
	});

	test("says when the gifts open, on an event that links to them", () => {
		expect(top([smissmas])).toContain(
			"Secret Santa gifts open 25 Dec, 00:00 UTC."
		);
		expect(top([smissmas], "open")).toContain("Secret Santa gifts are open.");
		expect(top([smissmas], "done")).not.toContain("Secret Santa gifts");
		expect(top([event({})])).not.toContain("Secret Santa gifts");
	});
});

describe("SeasonComingUp, on /events before a season starts", () => {
	const newYear = event({
		endsAt: "2027-01-02T16:00:00.000Z",
		id: "e".repeat(24),
		kind: "other",
		links: [{ href: "/contracts/campaign", label: "New Year campaign" }],
		rewards: ["3 Party Poppers"],
		startsAt: "2026-12-30T16:00:00.000Z",
		status: "upcoming",
		title: "New Year 2027",
	});
	const soon = (events: SeasonalEvent[], at: string) =>
		renderToStaticMarkup(
			<SeasonComingUp events={events} now={Date.parse(at)} />
		);

	test("shows an event from a week before its start, with its link", () => {
		const html = soon([newYear], "2026-12-23T00:00:00.000Z");
		expect(html).toContain("Coming up");
		expect(html).toContain("New Year 2027");
		expect(html).toContain("Starts in 7 days");
		expect(html).toContain('href="/contracts/campaign"');
		// The rewards are on /events/seasonal: the card stays short here.
		expect(html).not.toContain("Party Poppers");
	});

	test("is nothing more than a week before", () => {
		expect(soon([newYear], "2026-12-22T23:59:59.000Z")).toBe("");
	});

	test("leaves out what is on now and what has been", () => {
		const at = "2026-12-31T12:00:00.000Z";
		expect(soon([{ ...newYear, status: "current" }], at)).toBe("");
		expect(soon([{ ...newYear, status: "past" }], at)).toBe("");
		expect(soon([], at)).toBe("");
	});

	test("the event that starts first stands first", () => {
		const petWeek = event({
			endsAt: "2027-01-09T16:00:00.000Z",
			id: "f".repeat(24),
			startsAt: "2027-01-02T16:00:00.000Z",
			status: "upcoming",
			title: "Pet Week",
		});
		const html = soon([petWeek, newYear], "2026-12-28T00:00:00.000Z");
		expect(html.indexOf("New Year 2027")).toBeLessThan(
			html.indexOf("Pet Week")
		);
		expect(html).toContain("Pet Week");
	});
});
