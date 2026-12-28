import { describe, expect, test } from "bun:test";

import {
	isLongRead,
	LONG_READ_LIMIT_MS,
	PAGE_READ_LIMIT_MS,
	READ_LIMIT_MS,
	readLimitOf,
} from "./read-limits";

describe("read limits", () => {
	test("the API answers before the website gives up", () => {
		expect(READ_LIMIT_MS).toBeLessThan(PAGE_READ_LIMIT_MS);
	});

	test("only sitemap listings and files may take long", () => {
		expect(isLongRead("/api/seo/sitemap")).toBe(true);
		expect(isLongRead("/api/seo/sitemap/items?page=2")).toBe(true);
		expect(isLongRead("/api/commerce/ledger/csv?kind=trades")).toBe(true);
		expect(
			isLongRead("/api/core/account/export/64b000000000000000000001")
		).toBe(true);
		expect(isLongRead("/api/core/account")).toBe(false);
		expect(isLongRead("/api/market/listings?sort=/csv")).toBe(false);
		expect(isLongRead("/api/servers")).toBe(false);
		expect(readLimitOf("/api/servers?region=eu")).toBe(PAGE_READ_LIMIT_MS);
		expect(readLimitOf("/api/commerce/ledger/csv")).toBe(LONG_READ_LIMIT_MS);
	});
});
