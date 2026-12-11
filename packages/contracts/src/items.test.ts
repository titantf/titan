import { describe, expect, test } from "bun:test";

import {
	ITEM_IMAGE_RANDOM,
	ITEM_IMAGE_UNKNOWN,
	itemImageUrl,
	normalizeQuality,
	qualityColor,
} from "./items";

describe("itemImageUrl", () => {
	test("legacy special cases", () => {
		expect(itemImageUrl("")).toBe(ITEM_IMAGE_UNKNOWN);
		expect(itemImageUrl(null)).toBe(ITEM_IMAGE_UNKNOWN);
		expect(itemImageUrl(undefined)).toBe(ITEM_IMAGE_UNKNOWN);
		expect(itemImageUrl("/")).toBe(ITEM_IMAGE_UNKNOWN);
		expect(itemImageUrl("random")).toBe(ITEM_IMAGE_RANDOM);
	});

	test("relative paths resolve under /assets/", () => {
		expect(itemImageUrl("images/items/hat.png")).toBe(
			"/assets/images/items/hat.png"
		);
		expect(itemImageUrl("/images/items/hat.png")).toBe(
			"/assets/images/items/hat.png"
		);
	});

	test("absolute http(s) URLs pass through", () => {
		expect(itemImageUrl("https://cdn.example/x.png")).toBe(
			"https://cdn.example/x.png"
		);
	});

	test("protocol-relative URLs cannot escape the asset origin", () => {
		expect(itemImageUrl("//evil.example/x.png")).toBe(
			"/assets/evil.example/x.png"
		);
	});

	test("is idempotent on its own output", () => {
		for (const input of ["", "random", "a/b.png", "https://x/y.png"]) {
			const once = itemImageUrl(input);
			expect(itemImageUrl(once)).toBe(once);
		}
	});
});

describe("quality helpers", () => {
	test("normalize case-insensitively", () => {
		expect(normalizeQuality("legendary")).toBe("Legendary");
		expect(normalizeQuality("nope")).toBeNull();
	});

	test("unknown qualities fall back to Common", () => {
		expect(qualityColor("Titanium")).toBe("rgb(235 75 75)");
		expect(qualityColor("???")).toBe(qualityColor("Common"));
	});
});

describe("ITEM_IMAGE_UNKNOWN", () => {
	test("is the small static placeholder, never the 2.5 MB unknown.gif", () => {
		expect(ITEM_IMAGE_UNKNOWN).toBe("/assets/images/items/unknown.png");
		expect(ITEM_IMAGE_UNKNOWN.endsWith(".gif")).toBe(false);
	});
});
