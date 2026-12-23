/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { pagesToPrerender } from "./prerender";

const page = (path: string, type?: string) => ({
	slugs: path.split("/").filter(Boolean),
	type,
});

describe("pagesToPrerender", () => {
	test("keeps every guide page, the index included", () => {
		const guides = [page(""), page("rules", "docs"), page("rules/bans")];
		expect(pagesToPrerender(guides)).toEqual(guides);
	});

	test("keeps the first API reference page of each folder", () => {
		const kept = pagesToPrerender([
			page("api/shop/list", "openapi"),
			page("api/shop/buy", "openapi"),
			page("api/forum/list", "openapi"),
			page("api/shop/sell", "openapi"),
			page("shop"),
		]);
		expect(kept.map((p) => p.slugs.join("/"))).toEqual([
			"api/shop/list",
			"api/forum/list",
			"shop",
		]);
	});
});
