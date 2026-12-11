/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	completionPercent,
	formatPercent,
	percentTone,
	visibleSections,
} from "./constants";

describe("collection progress", () => {
	test("an empty section is '—' in muted text, not 100% green", () => {
		const percent = completionPercent(0, 0);
		expect(percent).toBeNull();
		expect(formatPercent(percent)).toBe("—");
		expect(percentTone(percent)).toBe("text-muted-foreground");
	});

	test("incomplete progress is muted (never red), complete is green", () => {
		expect(percentTone(completionPercent(0, 10))).toBe("text-muted-foreground");
		expect(percentTone(completionPercent(3, 10))).toBe("text-muted-foreground");
		expect(percentTone(completionPercent(10, 10))).toBe("text-success");
		expect(formatPercent(completionPercent(1, 4))).toBe("25.00%");
	});
});

describe("collection series", () => {
	const item = { itemId: "a" };
	const series = (key: string, items: readonly { itemId: string }[]) => ({
		items,
		key,
		title: key,
	});

	test("a series without items is not shown, whatever it is called", () => {
		const shown = visibleSections([
			series("cards-1", [item]),
			series("cards-2", []),
			series("emotes", [item, { itemId: "b" }]),
			series("summer-challenge-2017", []),
		]);
		expect(shown.map((s) => s.key)).toEqual(["cards-1", "emotes"]);
	});

	test("every series with items stays, in order", () => {
		const all = [series("b", [item]), series("a", [item])];
		expect(visibleSections(all)).toEqual(all);
		expect(visibleSections([])).toEqual([]);
	});
});
