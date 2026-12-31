/// <reference types="bun" />
// The search box shares its line with the Filters button on a phone: a longer
// hint is cut in the middle of a word.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

/** What fits beside the button on a 390 wide phone. */
const PHONE_HINT = 22;

const HINT = /placeholder(?:: |=)"([^"]+)"/;

/** The hint of the search box in a file of the components folder. */
const hintOf = (path: string) => {
	const file = new URL(`../../${path}`, import.meta.url);
	return readFileSync(file, "utf8").match(HINT)?.[1] ?? "";
};

describe("a search hint fits its box on a phone", () => {
	for (const path of [
		"item-catalog/catalog-toolbar.tsx",
		"market/posts/board-filters.tsx",
		"servers/browser-toolbar.tsx",
	]) {
		test(path, () => {
			const hint = hintOf(path);
			expect(hint).not.toBe("");
			expect(hint.length).toBeLessThanOrEqual(PHONE_HINT);
		});
	}
});
