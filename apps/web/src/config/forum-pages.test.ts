/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { type ForumTab, tagHref } from "./forum-pages";

const href = (active: ForumTab, tag: string | null): string =>
	tagHref(active, tag);

describe("the forum's tag menu", () => {
	test("a tag keeps the feed you are on", () => {
		expect(href("top", "7")).toBe("/forum/category/7/top");
		expect(href("archive", "7")).toBe("/forum/category/7/archive");
		expect(href("new", "7")).toBe("/forum/category/7/latest");
		expect(href("overview", "7")).toBe("/forum/category/7");
	});

	test("so does going back to all tags", () => {
		expect(href("top", null)).toBe("/forum/top");
		expect(href("overview", null)).toBe("/forum");
	});

	test("from the votes and the search it opens the tag's overview", () => {
		expect(href("votes", "7")).toBe("/forum/category/7");
		expect(href("search", "7")).toBe("/forum/category/7");
		expect(href("votes", null)).toBe("/forum");
	});
});
