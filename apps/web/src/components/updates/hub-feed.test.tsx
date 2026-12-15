import { describe, expect, test } from "bun:test";
import type { UpdateCard, UpdatesPage } from "@hype/contracts/updates";

import {
	allSwitches,
	renderWithSwitches,
} from "@/lib/testing/render-with-switches";

import { HubFeed, joinPages, nextPageOf, rangeText } from "./hub-feed";
import type { HubParams } from "./hub-params";

const card = (id: string, date: string): UpdateCard => ({
	cover: null,
	date,
	href: `/updates/${id}`,
	id,
	major: false,
	slug: id,
	source: { kind: "hype-blog" },
	summary: `Notes for ${id}`,
	title: `Update ${id}`,
	type: "patch",
});

const page = (
	n: number,
	items: UpdateCard[],
	{ pages = 3, total = 60 } = {}
): UpdatesPage => ({ items, limit: 24, page: n, pages, total });

const NOUN = ["update", "updates"] as const;
const PARAMS: HubParams = { page: 1, q: "" };

describe("nextPageOf", () => {
	test("the page after, until the last", () => {
		expect(nextPageOf(page(1, []))).toBe(2);
		expect(nextPageOf(page(2, []))).toBe(3);
		expect(nextPageOf(page(3, []))).toBeUndefined();
	});
});

describe("joinPages", () => {
	test("keeps the order and drops a card a later page repeats", () => {
		const a = card("a", "2026-12-10T00:00:00Z");
		const b = card("b", "2026-12-01T00:00:00Z");
		const c = card("c", "2025-06-01T00:00:00Z");
		const ids = joinPages([page(1, [a, b]), page(2, [b, c])]).map((x) => x.id);
		expect(ids).toEqual(["a", "b", "c"]);
	});
});

describe("rangeText", () => {
	test("counts what is loaded so far", () => {
		expect(
			rangeText({ first: page(1, []), loaded: 48, noun: NOUN, total: 396 })
		).toBe("Showing 1 to 48 of 396 updates");
	});
	test("starts from the page the reader opened", () => {
		expect(
			rangeText({
				first: page(3, []),
				loaded: 24,
				noun: ["patch note", "patch notes"],
				total: 396,
				year: 2017,
			})
		).toBe("Showing 49 to 72 of 396 patch notes from 2017");
	});
	test("everything loaded: just the count", () => {
		expect(
			rangeText({ first: page(1, []), loaded: 1, noun: NOUN, total: 1 })
		).toBe("1 update");
	});
});

describe("HubFeed", () => {
	const first = page(1, [
		card("a", "2026-12-10T00:00:00Z"),
		card("b", "2025-03-01T00:00:00Z"),
	]);
	const render = (initial: UpdatesPage, params = PARAMS) =>
		renderWithSwitches(
			<HubFeed
				initial={initial}
				noun={NOUN}
				params={params}
				words={[]}
				years={[
					{ count: 40, year: 2026 },
					{ count: 20, year: 2025 },
				]}
			/>,
			allSwitches(true)
		);

	test("first page: the cards by year and a real link to the next page", () => {
		const html = render(first);
		expect(html).toContain("Update a");
		expect(html).toContain('id="y2026"');
		expect(html).toContain('id="y2025"');
		expect(html).toContain('href="/updates?page=2"');
		expect(html).toContain('rel="next"');
		expect(html).toContain("Load older updates");
		expect(html).not.toContain("Show the newest");
		expect(html).toContain("Showing 1 to 2 of 60 updates");
	});

	test("the next page keeps the filters", () => {
		const html = render(first, { page: 1, q: "", type: "patch", year: 2025 });
		expect(html).toContain(
			'href="/updates?type=patch&amp;year=2025&amp;page=2"'
		);
	});

	test("opened on a later page: a way back to the newest", () => {
		const html = render(page(2, [card("c", "2024-01-01T00:00:00Z")]), {
			page: 2,
			q: "",
		});
		expect(html).toContain("Show the newest updates");
		expect(html).toContain('href="/updates"');
		expect(html).toContain('href="/updates?page=3"');
	});

	test("last page: no link, says it is the end", () => {
		const html = render(
			page(1, [card("a", "2026-12-10T00:00:00Z")], { pages: 1, total: 1 })
		);
		expect(html).not.toContain('rel="next"');
		expect(html).toContain("You have reached the oldest update.");
	});

	test("a search ends with every match", () => {
		const html = render(
			page(1, [card("a", "2026-12-10T00:00:00Z")], { pages: 1, total: 1 }),
			{ page: 1, q: "medic" }
		);
		expect(html).toContain("That is every update that matches.");
		expect(html).not.toContain("Showing");
	});
});
