import { describe, expect, test } from "bun:test";
import type { UpdateCard, UpdatesPage } from "@hype/contracts/updates";

import {
	allSwitches,
	renderWithSwitches,
} from "@/lib/testing/render-with-switches";

import { byYear, EventHistory } from "./event-history";

const card = (
	id: string,
	date: string,
	extra: Partial<UpdateCard> = {}
): UpdateCard => ({
	cover: null,
	date,
	href: `/updates/${id}-slug`,
	id,
	major: false,
	slug: `${id}-slug`,
	source: { kind: "hype-events" },
	summary: `About ${id}`,
	title: `Event ${id}`,
	type: "event",
	...extra,
});

const page = (
	items: UpdateCard[],
	{ pages = 1, total = items.length } = {}
): UpdatesPage => ({ items, limit: 24, page: 1, pages, total });

const YEARS = [
	{ count: 1, year: 2026 },
	{ count: 19, year: 2021 },
	{ count: 6, year: 2019 },
];

const render = (initial: UpdatesPage) =>
	renderWithSwitches(
		<EventHistory initial={initial} years={YEARS} />,
		allSwitches(true)
	);

describe("byYear", () => {
	test("groups in API order, newest year first", () => {
		const groups = byYear([
			card("a", "2026-12-10T00:00:00Z"),
			card("b", "2021-11-24T16:00:00Z"),
			card("c", "2021-09-30T16:00:00Z"),
		]);
		expect(groups.map((g) => [g.year, g.items.length])).toEqual([
			[2026, 1],
			[2021, 2],
		]);
	});
});

describe("EventHistory", () => {
	test("past events by year, each opening its entry", () => {
		const html = render(
			page([
				card("advent", "2026-12-10T03:20:00Z", { major: true }),
				card("halloween", "2021-09-30T16:00:00Z", {
					cover: { alt: "Halloween", url: "https://i.imgur.com/p7TzAWm.jpeg" },
				}),
			])
		);
		expect(html).toContain("Event history");
		expect(html).toContain("2 events since 2019");
		expect(html).toContain('id="events-2026"');
		expect(html).toContain('id="events-2021"');
		expect(html).toContain("19 events");
		expect(html).toContain('href="/updates/halloween-slug"');
		expect(html).toContain("https://i.imgur.com/p7TzAWm.jpeg");
		expect(html).toContain("Major");
		expect(html).toContain('href="/updates?type=event"');
		expect(html).not.toContain("Load older events");
	});

	test("more pages: a button to load older events", () => {
		const html = render(
			page([card("a", "2021-01-01T00:00:00Z")], { pages: 2, total: 30 })
		);
		expect(html).toContain("30 events since 2019");
		expect(html).toContain("Load older events");
	});
});
