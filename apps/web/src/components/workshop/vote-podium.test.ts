/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { podiumPlaces, topOptions } from "./vote-podium";

const rows = (...values: number[]) =>
	values.map((value, i) => ({ id: `o${i}`, value }));

describe("topOptions", () => {
	const options = (count: number) =>
		Array.from({ length: count }, (_, i) => ({ id: i, percentage: i }));

	test("a short list stays whole and in its order", () => {
		const { more, shown } = topOptions(options(8));
		expect(more).toBe(0);
		expect(shown.map(({ id }) => id)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
	});

	test("a long list keeps the best six and counts the rest", () => {
		const { more, shown } = topOptions(options(60));
		expect(more).toBe(54);
		expect(shown.map(({ id }) => id)).toEqual([59, 58, 57, 56, 55, 54]);
	});
});

describe("podiumPlaces", () => {
	test("the top three counts get gold, silver and bronze", () => {
		const places = podiumPlaces(rows(4, 9, 1, 6, 2));
		expect(places.get("o1")).toBe(1);
		expect(places.get("o3")).toBe(2);
		expect(places.get("o0")).toBe(3);
		expect(places.has("o4")).toBe(false);
		expect(places.has("o2")).toBe(false);
	});

	test("ties share a place and skip the next one", () => {
		const places = podiumPlaces(rows(5, 5, 3, 2));
		expect(places.get("o0")).toBe(1);
		expect(places.get("o1")).toBe(1);
		expect(places.get("o2")).toBe(3);
		expect(places.has("o3")).toBe(false);
	});

	test("options without votes get no medal", () => {
		expect(podiumPlaces(rows(0, 0)).size).toBe(0);
		expect([...podiumPlaces(rows(2, 0)).keys()]).toEqual(["o0"]);
	});
});
