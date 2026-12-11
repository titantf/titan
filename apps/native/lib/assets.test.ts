/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { itemThumbUrl, resolveAssetUrl } from "./assets";

const SITE = "https://hype.example";

describe("resolveAssetUrl", () => {
	test("resolves site-relative paths and keeps absolute URLs", () => {
		expect(resolveAssetUrl("/avatars/a.png", SITE)).toBe(
			"https://hype.example/avatars/a.png"
		);
		expect(resolveAssetUrl("https://cdn.example/a.png", SITE)).toBe(
			"https://cdn.example/a.png"
		);
		expect(resolveAssetUrl("", SITE)).toBeNull();
		expect(resolveAssetUrl(null, SITE)).toBeNull();
	});
});

describe("itemThumbUrl", () => {
	test("raw stored paths (market APIs) are served from /assets/", () => {
		expect(itemThumbUrl("images/items/battle_cry.png", SITE)).toBe(
			"https://hype.example/assets/images/items/battle_cry.png"
		);
	});

	test("already-resolved /assets/ URLs (inventory) are unchanged", () => {
		expect(itemThumbUrl("/assets/images/items/battle_cry.png", SITE)).toBe(
			"https://hype.example/assets/images/items/battle_cry.png"
		);
	});

	test("absolute and empty images", () => {
		expect(itemThumbUrl("https://cdn.example/x.png", SITE)).toBe(
			"https://cdn.example/x.png"
		);
		expect(itemThumbUrl("random", SITE)).toBe(
			"https://hype.example/assets/images/items/random.png"
		);
		expect(itemThumbUrl(null, SITE)).toBeNull();
	});
});
