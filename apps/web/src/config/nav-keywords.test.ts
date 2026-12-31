/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

import { pageResults } from "@/lib/page-search";

import { navGroups } from "./nav";
import { KEYWORD_HREFS, navKeywords } from "./nav-keywords";

const pages = navGroups.flatMap((group) =>
	group.items.flatMap((item) => [
		item.href as string,
		...(item.children ?? []).flatMap((child) => [
			child.href as string,
			...(child.pages ?? []).map((page) => page.href as string),
		]),
	])
);

describe("the other words of the pages", () => {
	test("each belongs to a page of the menu, so a moved page keeps its words", () => {
		expect(KEYWORD_HREFS.filter((href) => !pages.includes(href))).toEqual([]);
	});

	test("the search finds a page by them", () => {
		expect(navKeywords("/market")).toContain("black market");
		expect(navKeywords("/no-such-page")).toBeUndefined();
		const found = pageResults("black market", null).map((page) => page.href);
		expect(found[0]).toBe("/market");
	});

	test("the menu does not load them: it is on every page", () => {
		const importers = readdirSync(import.meta.dir).filter(
			(name) =>
				name.endsWith(".ts") &&
				!name.includes(".test.") &&
				readFileSync(`${import.meta.dir}/${name}`, "utf8").includes(
					'/nav-keywords"'
				)
		);
		expect(importers).toEqual([]);
	});
});
