/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { SeasonalEvent } from "@hype/contracts/seasonal-events";
import { renderToStaticMarkup } from "react-dom/server";

import { SeasonalEventsView } from "./seasonal-events";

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
		expect(html).toContain("Starts in 10 days");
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
