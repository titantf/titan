/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { detailTitleStep, itemGrid, textLines } from "./detail-layout";

describe("detail card layout", () => {
	test("a longer title is set smaller", () => {
		expect(detailTitleStep("Coinflip #12")).toEqual({ lines: 2, size: 72 });
		expect(detailTitleStep("Strange Professional Killstreak").size).toBe(56);
		expect(detailTitleStep("x".repeat(60))).toEqual({ lines: 3, size: 44 });
	});

	test("the text gets the lines the title, the person and the facts leave", () => {
		const long = "A map with a name that takes three lines of the card";
		const crowded = textLines({ facts: true, person: true, title: long });
		const roomy = textLines({ facts: false, person: false, title: "Dust" });
		expect(crowded).toBeGreaterThanOrEqual(1);
		expect(roomy).toBeGreaterThan(crowded);
		expect(textLines({ facts: true, person: true, title: "" })).toBe(4);
	});

	test("the grid stays inside the panel", () => {
		for (const count of [1, 2, 4, 5, 9]) {
			const { columns, tile } = itemGrid(count);
			expect(columns * tile + (columns - 1) * 16).toBeLessThanOrEqual(450);
		}
	});
});
