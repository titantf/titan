/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	detailTitleStep,
	eventTitleStep,
	fitFacts,
	itemGrid,
	LEAD_TILES,
	tagFits,
	textLines,
	wrappedLines,
} from "./detail-layout";

describe("detail card layout", () => {
	test("a longer title is set smaller", () => {
		expect(detailTitleStep("Coinflip #12")).toEqual({ lines: 2, size: 72 });
		expect(detailTitleStep("Strange Professional Killstreak").size).toBe(56);
		expect(detailTitleStep("x".repeat(60))).toEqual({ lines: 4, size: 36 });
	});

	test("the text gets the lines the title, the person and the facts leave", () => {
		const long = "A map with a name that takes three lines of the card";
		const crowded = textLines({ facts: true, person: true, title: long });
		const roomy = textLines({ facts: false, person: false, title: "Dust" });
		expect(crowded).toBeGreaterThanOrEqual(1);
		expect(roomy).toBeGreaterThan(crowded);
		expect(textLines({ facts: true, person: true, title: "" })).toBe(4);
	});

	test("a word too wide for the column is set smaller", () => {
		expect(detailTitleStep("WWWWWWWWWW").size).toBe(44);
		expect(detailTitleStep("Dust").size).toBe(72);
	});

	test("a long name is set so that it is not cut", () => {
		for (const title of [
			"Overclocked Grandpa, the 90-year-old gamer's Rocket Launcher",
			"Patch 2.1.98: Discord Enhancements, XP Badges, Supplies Update",
			"Strange Professional Killstreak",
		]) {
			const { lines, size } = detailTitleStep(title);
			expect(wrappedLines(title, size)).toBeLessThanOrEqual(lines);
			// Under it there is still room for a line, with a person and facts.
			expect(
				textLines({ facts: true, person: true, title })
			).toBeGreaterThanOrEqual(1);
		}
	});

	test("a title is counted in the lines it takes, not in characters", () => {
		expect(wrappedLines("Coinflip", 72)).toBe(1);
		expect(wrappedLines("Latest from [TITAN] The Titan Guild", 56)).toBe(3);
		// One word that goes on over the edge of the column.
		expect(wrappedLines("x".repeat(30), 44)).toBe(2);
	});

	test("an event's title is set so that it is not cut", () => {
		const COLUMN = 520;
		expect(eventTitleStep("Trivia night", COLUMN)).toEqual({
			lines: 3,
			size: 72,
		});
		const long = "Monthly Moderator Acceptance Review";
		const { lines, size } = eventTitleStep(long, COLUMN);
		expect(size).toBe(56);
		expect(wrappedLines(long, size, COLUMN)).toBeLessThanOrEqual(lines);
		for (const title of ["Trivia", long, "word ".repeat(18)]) {
			const step = eventTitleStep(title, COLUMN);
			expect(step.lines * step.size * 1.02).toBeLessThanOrEqual(240);
		}
	});

	test("a tag has to end before the picture", () => {
		expect(tagFits("Workshop: Item")).toBe(true);
		expect(tagFits("Workshop: Melee weapon")).toBe(true);
		expect(tagFits("Workshop: Gravestone Message")).toBe(false);
	});

	test("the figures share one row, and the last goes when they do not", () => {
		const waves = { label: "Waves", value: "7" };
		const runs = { label: "Ranked runs", value: "1,204" };
		const time = { label: "Best time", value: "12:04.345" };
		expect(fitFacts([time, runs, waves])).toEqual({
			facts: [time, runs, waves],
			size: 38,
		});
		const wide = { label: "Best time", value: "1:12:04 (x1000, extended)" };
		expect(fitFacts([wide, runs, waves])).toEqual({ facts: [wide], size: 38 });
		// Alone and still wider than the column: set smaller.
		const wider = { ...wide, value: "1:12:04 (x1000, extended run)" };
		expect(fitFacts([wider, runs, waves])).toEqual({
			facts: [wider],
			size: 32,
		});
		expect(fitFacts([]).facts).toEqual([]);
	});

	test("the column beside a large item is as high as it, inside the panel", () => {
		const { beside, gap, large, small } = LEAD_TILES;
		expect(large + gap + small).toBeLessThanOrEqual(450);
		expect(beside * small + (beside - 1) * gap).toBeLessThanOrEqual(large);
	});

	test("the grid stays inside the panel", () => {
		for (const count of [1, 2, 4, 5, 9]) {
			const { columns, tile } = itemGrid(count);
			expect(columns * tile + (columns - 1) * 16).toBeLessThanOrEqual(450);
		}
	});
});
