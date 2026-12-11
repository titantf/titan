/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { LOG_DETAIL_MAX_CHARS, logDetail, logUrl } from "./downloads-fetch";

describe("logDetail: a fixed length for log details", () => {
	test("a detail up to the limit is kept as it is", () => {
		expect(logDetail("HTTP 404")).toBe("HTTP 404");
		const full = "x".repeat(LOG_DETAIL_MAX_CHARS);
		expect(logDetail(full)).toBe(full);
	});

	test("a longer one is cut to the limit, marked with an ellipsis", () => {
		const cut = logDetail("k".repeat(LOG_DETAIL_MAX_CHARS + 1));
		expect(Array.from(cut)).toHaveLength(LOG_DETAIL_MAX_CHARS);
		expect(cut).toBe(`${"k".repeat(LOG_DETAIL_MAX_CHARS - 1)}…`);
	});

	test("the cut never splits a character made of two UTF-16 units", () => {
		const cut = logDetail("🙂".repeat(LOG_DETAIL_MAX_CHARS * 2));
		expect(Array.from(cut)).toHaveLength(LOG_DETAIL_MAX_CHARS);
		expect(cut).toBe(`${"🙂".repeat(LOG_DETAIL_MAX_CHARS - 1)}…`);
		expect(cut.isWellFormed()).toBe(true);
	});
});

test("logUrl drops the query and the fragment", () => {
	expect(logUrl(new URL("https://downloads.titan.tf/a/b.exe?t=1#x"))).toBe(
		"https://downloads.titan.tf/a/b.exe"
	);
});
