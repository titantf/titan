import { describe, expect, test } from "bun:test";

import { firstNew, nearestStop } from "./focus-near";

const STOPS = ["search", "map", "mode", "clear", "first row"];
const without =
	(...gone: string[]) =>
	(stop: string) =>
		!gone.includes(stop);

describe("where the focus goes when the pressed button is gone", () => {
	test("a filter's cross: the filter before it", () => {
		expect(nearestStop(STOPS, 2, without("mode"))).toBe("map");
	});

	test("Clear filters: past the crosses that went with it", () => {
		expect(nearestStop(STOPS, 3, without("map", "mode", "clear"))).toBe(
			"search"
		);
	});

	test("nothing before it: the next one", () => {
		expect(nearestStop(STOPS, 0, without("search"))).toBe("map");
	});

	test("a button that is only disabled: the next one first", () => {
		expect(nearestStop(STOPS, 3, without("clear"), true)).toBe("first row");
	});

	test("nothing left: nowhere", () => {
		expect(nearestStop(STOPS, 1, () => false)).toBeUndefined();
	});
});

describe("where the focus goes when a list grows and its button is gone", () => {
	const known = new Set(["search", "card 1", "card 2", "more", "footer"]);
	const before = new Set(["search", "card 1", "card 2"]);
	const any = () => true;

	test("the first new card, not the ones already read", () => {
		const now = ["search", "card 1", "card 2", "card 3", "card 4", "footer"];
		expect(firstNew(now, before, known, any)).toBe("card 3");
	});

	test("nothing new yet, while the list loads: nowhere", () => {
		const now = ["search", "card 1", "card 2", "footer"];
		expect(firstNew(now, before, known, any)).toBeUndefined();
	});

	test("something new above the list does not count", () => {
		const now = ["notice", "search", "card 1", "card 2", "footer"];
		expect(firstNew(now, before, known, any)).toBeUndefined();
	});
});
