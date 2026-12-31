/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { workshopHref } from "./workshop-href";

const href = (query: string) => workshopHref(new URLSearchParams(query));

describe("workshopHref", () => {
	test("By me alone is its own page and keeps the other filters", () => {
		expect(href("scope=mine")).toBe("/workshop/mine");
		expect(href("scope=mine&types=Map&sort=top")).toBe(
			"/workshop/mine?types=Map&sort=top"
		);
	});

	test("every other scope is a filter of the whole list", () => {
		expect(href("")).toBe("/workshop");
		expect(href("types=Map")).toBe("/workshop?types=Map");
		expect(href("scope=favourites")).toBe("/workshop?scope=favourites");
		expect(href("scope=mine%2Cothers")).toBe("/workshop?scope=mine%2Cothers");
	});
});
