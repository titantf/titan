/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { pageParam } from "./page-links";

describe("pageParam", () => {
	test("reads the page number", () => {
		expect(pageParam("3")).toBe(3);
	});

	test("starts at page 1 without a usable number", () => {
		for (const raw of [undefined, "", "abc", "0", "-4"]) {
			expect(pageParam(raw)).toBe(1);
		}
	});

	test("stays under the limit of the API", () => {
		expect(pageParam("99999999")).toBe(1000);
	});

	test("keeps the first of a repeated param", () => {
		expect(pageParam(["2", "5"])).toBe(2);
		expect(pageParam([])).toBe(1);
	});
});
