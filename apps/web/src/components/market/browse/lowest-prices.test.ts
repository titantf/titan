/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { itemGroups } from "./lowest-prices";

const ids = (count: number) =>
	Array.from({ length: count }, (_, n) => `item-${n}`);

describe("itemGroups", () => {
	test("a stall of more than 60 items leaves none out", () => {
		const groups = itemGroups(ids(130));
		expect(groups.map((group) => group.length)).toEqual([60, 60, 10]);
		expect(groups.flat()).toEqual(ids(130));
	});

	test("an item listed twice is asked for once, and no item is no read", () => {
		expect(itemGroups(["a", "b", "a"])).toEqual([["a", "b"]]);
		expect(itemGroups([])).toEqual([]);
	});

	test("the next page of the list keeps the full groups before it", () => {
		expect(itemGroups(ids(90))[0]).toEqual(itemGroups(ids(60))[0]);
	});
});
