/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { docsResults } from "./found";
import { namedPage, withNamedPages } from "./named-pages";
import type { DocsSearchHit } from "./shared";

const PAGES = [
	namedPage("Settings", "/docs/account/settings"),
	namedPage("Inventory", "/docs/economy/inventory"),
];
const HIT: DocsSearchHit = {
	content: "Settings",
	id: "1",
	type: "page",
	url: "/docs/account/settings",
};

describe("docs pages found by their title (#2323)", () => {
	test("a slip of the finger still finds the page", () => {
		for (const [typed, title] of [
			["setings", "Settings"],
			["inventry", "Inventory"],
		] as const) {
			const [first] = docsResults(typed, withNamedPages(typed, [], PAGES));
			expect(first?.title).toBe(title);
		}
	});

	test("a page the index found is not listed twice", () => {
		expect(withNamedPages("settings", [HIT], PAGES)).toEqual([HIT]);
		expect(withNamedPages("jackpot", [HIT], PAGES)).toEqual([HIT]);
	});
});
