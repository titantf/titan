import { describe, expect, test } from "bun:test";

import {
	contentSorts,
	defaultContentSort,
	orderCards,
	readContentParams,
	yearOptions,
} from "./content-order";

// The order the server sent (a search: title hits first, then newest).
const cards = [
	{ number: "2.1.10", publishedAt: "2024-06-01T00:00:00Z", title: "Pinned" },
	{ number: "2.1.9", publishedAt: "2025-01-05T00:00:00Z", title: "beta" },
	{ number: "2.1.2", publishedAt: "2024-12-31T23:00:00Z", title: "Alpha" },
	{ number: "2.0", publishedAt: "2019-03-01T00:00:00Z", title: "Zulu" },
];
const titles = (rows: readonly { title: string }[]) => rows.map((r) => r.title);

describe("orderCards", () => {
	test("best match keeps the server order", () => {
		expect(titles(orderCards(cards, "best", ""))).toEqual(titles(cards));
	});
	test("newest, oldest, title and version", () => {
		expect(titles(orderCards(cards, "newest", ""))).toEqual([
			"beta",
			"Alpha",
			"Pinned",
			"Zulu",
		]);
		expect(titles(orderCards(cards, "oldest", ""))).toEqual([
			"Zulu",
			"Pinned",
			"Alpha",
			"beta",
		]);
		expect(titles(orderCards(cards, "title", ""))).toEqual([
			"Alpha",
			"beta",
			"Pinned",
			"Zulu",
		]);
		expect(titles(orderCards(cards, "version", ""))).toEqual([
			"Pinned",
			"beta",
			"Alpha",
			"Zulu",
		]);
	});
	test("a year keeps only that UTC year, in the chosen order", () => {
		expect(titles(orderCards(cards, "oldest", "2024"))).toEqual([
			"Pinned",
			"Alpha",
		]);
		expect(orderCards(cards, "newest", "2030")).toEqual([]);
	});
});

describe("options and params", () => {
	test("years with posts, newest first", () => {
		expect(yearOptions(cards).map((o) => o.value)).toEqual([
			"2025",
			"2024",
			"2019",
		]);
	});
	test("an asked year stays a choice when the search found nothing in it", () => {
		expect(yearOptions(cards, "2023").map((o) => o.value)).toEqual([
			"2025",
			"2024",
			"2023",
			"2019",
		]);
		expect(yearOptions(cards, "1999").map((o) => o.value)).not.toContain(
			"1999"
		);
		expect(yearOptions(cards, "abcd")).toHaveLength(3);
	});
	test("version only where cards have one, best match only while searching", () => {
		expect(contentSorts(false, false).map((o) => o.value)).toEqual([
			"newest",
			"oldest",
			"title",
		]);
		expect(contentSorts(true, true).map((o) => o.value)).toEqual([
			"best",
			"newest",
			"oldest",
			"title",
			"version",
		]);
	});
	test("unknown sort or year falls back to the default", () => {
		const years = yearOptions(cards);
		expect(
			readContentParams(
				{ sort: "version", year: "1999" },
				contentSorts(false, false),
				years,
				false
			)
		).toEqual({ sort: "newest", year: "" });
		expect(
			readContentParams(
				{ sort: "best" },
				contentSorts(false, true),
				years,
				true
			)
		).toEqual({ sort: "best", year: "" });
		expect(
			readContentParams(
				{ sort: "best" },
				contentSorts(false, false),
				years,
				false
			)
		).toEqual({ sort: "newest", year: "" });
		expect(
			readContentParams(
				{ sort: "title", year: "2019" },
				contentSorts(false, false),
				years,
				false
			)
		).toEqual({ sort: "title", year: "2019" });
		expect(defaultContentSort(true)).toBe("best");
	});
});
