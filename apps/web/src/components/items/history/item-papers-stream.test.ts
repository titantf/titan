/// <reference types="bun" />
/**
 * On a phone the in-game preview is the largest text of an item's page. With
 * `ssr: false` or a loading block, `dynamic` leaves it out of the first HTML or
 * hides it until the scripts have run: it came after 9 seconds (#1459).
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const papers = readFileSync(join(import.meta.dir, "item-papers.tsx"), "utf8");

describe("the in-game preview of an item's page", () => {
	test("is in the first HTML, not in a piece that comes later", () => {
		// With options, such as a loading block, `dynamic(` ends its line.
		expect(papers).toContain("const ItemPreview = dynamic(() =>\n");
		expect(papers).toContain("known ? ItemPreview : LazyItemPreview");
	});
});
