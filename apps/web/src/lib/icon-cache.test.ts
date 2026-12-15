import { describe, expect, test } from "bun:test";

import {
	BARE_ICON_CACHE,
	HASHED_ICON_CACHE,
	iconCacheControl,
} from "./icon-cache";

const cacheOf = (pathname: string, search: string) =>
	iconCacheControl(pathname, new URLSearchParams(search));

describe("iconCacheControl", () => {
	test("the hashed links Next writes into the head are kept for a year", () => {
		expect(cacheOf("/favicon.ico", "?favicon.1mb4boxxq7-id.ico")).toBe(
			HASHED_ICON_CACHE
		);
		expect(cacheOf("/icon.svg", "?icon.0mz1kecjfi6ui.svg")).toBe(
			HASHED_ICON_CACHE
		);
		expect(cacheOf("/apple-icon.png", "?apple-icon.2kdv_i040vvkh.png")).toBe(
			HASHED_ICON_CACHE
		);
		expect(cacheOf("/icon.svg", "?3f2a9c0d1e4b5a68")).toBe(HASHED_ICON_CACHE);
		// The server may re-serialize the lone key with a trailing "=".
		expect(cacheOf("/icon.svg", "?icon.0mz1kecjfi6ui.svg=")).toBe(
			HASHED_ICON_CACHE
		);
		expect(HASHED_ICON_CACHE).toContain("immutable");
	});

	test("bare or hand-made queries get the short cache", () => {
		expect(cacheOf("/favicon.ico", "")).toBe(BARE_ICON_CACHE);
		expect(cacheOf("/favicon.ico", "?v=2")).toBe(BARE_ICON_CACHE);
		expect(cacheOf("/icon.svg", "?icon.0mz1kecjfi6ui.svg&x=1")).toBe(
			BARE_ICON_CACHE
		);
		// Another icon's hash on this path is not this file's version.
		expect(cacheOf("/favicon.ico", "?icon.0mz1kecjfi6ui.svg")).toBe(
			BARE_ICON_CACHE
		);
		expect(BARE_ICON_CACHE).not.toContain("immutable");
	});

	test("other paths are left alone", () => {
		expect(cacheOf("/", "")).toBeNull();
		expect(cacheOf("/img/icon.svg", "?icon.abc.svg")).toBeNull();
	});
});
