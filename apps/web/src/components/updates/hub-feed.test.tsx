import { describe, expect, test } from "bun:test";
import type { UpdateCard, UpdatesPage } from "@hype/contracts/updates";

import {
	allSwitches,
	renderWithSwitches,
} from "@/lib/testing/render-with-switches";

import { HubFeed, joinPages, nextPageOf, rangeText } from "./hub-feed";
import {
	type HubParams,
	hubHref,
	hubNoindex,
	hubQuery,
	hubTitle,
	mayBeEmpty,
	readHubParams,
} from "./hub-params";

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

describe("the order in the address", () => {
	test("read, kept by the other links, left out when it is the default", () => {
		const oldest = readHubParams({ page: "3", sort: "oldest", year: "2017" });
		expect(oldest.sort).toBe("oldest");
		expect(hubQuery(oldest).sort).toBe("oldest");
		expect(String(hubHref(oldest))).toBe(
			"/updates?year=2017&sort=oldest&page=3"
		);
		expect(String(hubHref(oldest, { type: "fix", year: null }))).toBe(
			"/updates?type=fix&sort=oldest"
		);
		expect(String(hubHref(oldest, { sort: "newest" }))).toBe(
			"/updates?year=2017"
		);
	});
	test("an unknown order is newest first", () => {
		const params = readHubParams({ sort: "best" });
		expect(params.sort).toBe("newest");
		expect(hubQuery(params).sort).toBeUndefined();
		expect(String(hubHref(params))).toBe("/updates");
	});
});

describe("the label in the address", () => {
	test("a label is a filter of the list; anything else is dropped", () => {
		const params = readHubParams({ type: "promo", year: "2017" });
		expect(params.type).toBe("promo");
		expect(hubQuery(params).type).toBe("promo");
		expect(String(hubHref(params))).toBe("/updates?type=promo&year=2017");
		expect(String(hubHref(params, { type: null }))).toBe("/updates?year=2017");
		expect(readHubParams({ type: "patch" }).type).toBeUndefined();
	});
	test("the blog is a page of its own", () => {
		const params = readHubParams({ type: "fix", year: "2017" }, true);
		expect(hubQuery(params).type).toBe("blog");
		expect(String(hubHref(params))).toBe("/blog?year=2017");
		expect(String(hubHref(params, { type: null, year: null }))).toBe("/blog");
	});
});

describe("what search engines may list", () => {
	test("a page past the last one is not listed, a page with entries is", () => {
		const past = readHubParams({ page: "9999" }, true);
		expect(mayBeEmpty(past)).toBe(true);
		expect(hubNoindex(past, 0)).toBe(true);
		expect(hubNoindex(past, 24)).toBe(false);
	});
	test("a year or a label can be empty too, the plain lists are not asked", () => {
		expect(mayBeEmpty(readHubParams({ year: "1999" }))).toBe(true);
		expect(mayBeEmpty(readHubParams({ type: "promo" }))).toBe(true);
		expect(mayBeEmpty(readHubParams({}))).toBe(false);
		expect(mayBeEmpty(readHubParams({}, true))).toBe(false);
		expect(hubNoindex(readHubParams({}, true))).toBe(false);
	});
	test("a search and the oldest first stay out", () => {
		expect(hubNoindex(readHubParams({ q: "sniper" }))).toBe(true);
		expect(hubNoindex(readHubParams({ sort: "oldest" }))).toBe(true);
	});
});

describe("the title", () => {
	test("names the label, the year and the page of the address", () => {
		expect(hubTitle("Updates", readHubParams({}))).toBe("Updates");
		expect(
			hubTitle(
				"Updates",
				readHubParams({ page: "2", type: "promo", year: "2026" })
			)
		).toBe("Updates (Promo, 2026, page 2)");
		expect(hubTitle("Blog", readHubParams({ year: "2018" }, true))).toBe(
			"Blog (2018)"
		);
	});
});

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
				noun: ["blog post", "blog posts"],
				total: 396,
				year: 2017,
			})
		).toBe("Showing 49 to 72 of 396 blog posts from 2017");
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
		const html = render(first, { page: 1, q: "", type: "fix", year: 2025 });
		expect(html).toContain('href="/updates?type=fix&amp;year=2025&amp;page=2"');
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

	test("oldest first: the words turn around", () => {
		const params: HubParams = { page: 2, q: "", sort: "oldest" };
		const html = render(page(2, [card("c", "2015-01-01T00:00:00Z")]), params);
		expect(html).toContain("Show the oldest updates");
		expect(html).toContain("Load newer updates");
		expect(html).toContain('href="/updates?sort=oldest&amp;page=3"');
		const end = render(
			page(1, [card("a", "2015-01-01T00:00:00Z")], { pages: 1, total: 1 }),
			{ ...params, page: 1 }
		);
		expect(end).toContain("You have reached the newest update.");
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
