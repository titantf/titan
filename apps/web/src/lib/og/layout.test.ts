/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	fillShare,
	gradientLine,
	insideBox,
	isLight,
	itemNameStep,
	qualityFill,
	sectionTitleStep,
	serverNameStep,
	threadTitleStep,
	tooSmall,
} from "./layout";

describe("text size steps (mockup notes)", () => {
	test("item name: 92 up to 7, 66 up to 14, 50 on up to three lines", () => {
		expect(itemNameStep("Chest").size).toBe(92);
		expect(itemNameStep("Supply Crate").size).toBe(66);
		expect(itemNameStep("Mann Co. Supply Crate Key")).toEqual({
			lines: 3,
			size: 50,
		});
	});

	test("thread title: 76 up to 24, 60 up to 48, 46 beyond, four lines at most", () => {
		expect(threadTitleStep("i just want the 20 gems")).toEqual({
			lines: 4,
			size: 76,
		});
		expect(threadTitleStep("x".repeat(48)).size).toBe(60);
		expect(threadTitleStep("x".repeat(49))).toEqual({ lines: 4, size: 46 });
	});

	test("section title: smaller when one word is too wide for the card", () => {
		expect(sectionTitleStep("Community feed", 500).size).toBe(76);
		expect(sectionTitleStep("Creator sponsorship", 540).size).toBe(76);
		expect(sectionTitleStep("Leaderboards", 540)).toEqual({
			lines: 3,
			size: 64,
		});
		// Nine letters, but wide ones (#5404).
		expect(sectionTitleStep("Weapondex", 500).size).toBe(64);
	});

	test("server name: 108 up to 6, 76 up to 12, 54 on two lines", () => {
		expect(serverNameStep("x1000")).toEqual({ lines: 1, size: 108 });
		expect(serverNameStep("Dodgeball").size).toBe(76);
		expect(serverNameStep("titan.tf HK | x1000")).toEqual({
			lines: 2,
			size: 54,
		});
	});

	test("count characters, not UTF-16 units", () => {
		// Seven letters, one of them outside the BMP.
		expect(itemNameStep("ab\u{1d4b3}defg").size).toBe(92);
	});
});

describe("fillShare", () => {
	test("players over slots, capped at a full bar", () => {
		expect(fillShare(6, 24)).toBe(0.25);
		expect(fillShare(30, 24)).toBe(1);
	});

	test("an empty or slotless server has no fill", () => {
		expect(fillShare(0, 24)).toBe(0);
		expect(fillShare(3, 0)).toBe(0);
	});
});

describe("quality colours", () => {
	test("Epic purple gives the mockup panel stops", () => {
		const fill = qualityFill("rgb(172 0 230)");
		expect(fill.middle).toBe("#d24dff");
		expect(fill.mid).toBe("#ac00e6");
		expect(fill.edge).toBe("#570e7a");
	});

	test("ink on light qualities, white on dark ones", () => {
		expect(isLight("rgb(172 0 230)")).toBe(false);
		expect(isLight("#ffd700")).toBe(true);
		expect(isLight("#b2b2b2")).toBe(true);
		expect(isLight("#4b69ff")).toBe(false);
	});
});

describe("gradientLine", () => {
	test("a 90deg gradient runs left to right across the box", () => {
		expect(gradientLine(90, 1200, 630)).toEqual({
			x1: 0,
			x2: 1200,
			y1: 315,
			y2: 315,
		});
	});

	test("the 120deg page gradient runs top left to bottom right", () => {
		const line = gradientLine(120, 1200, 630);
		expect(line.x1).toBeCloseTo(13.6, 0);
		expect(line.y1).toBeCloseTo(-23.6, 0);
		expect(line.x2).toBeCloseTo(1186.4, 0);
		expect(line.y2).toBeCloseTo(653.6, 0);
	});
});

describe("tooSmall (server covers)", () => {
	const box = { height: 630, maxUpscale: 2, width: 640 };

	test("a 1280x720 mode cover is fine", () => {
		expect(tooSmall(1280, 720, box)).toBe(false);
	});

	test("a picture enlarged more than twice falls back", () => {
		expect(tooSmall(256, 144, box)).toBe(true);
		expect(tooSmall(undefined, 720, box)).toBe(true);
	});

	test("boxes without a limit take any size", () => {
		expect(tooSmall(16, 16, { height: 300, width: 300 })).toBe(false);
	});
});

test("insideBox: the whole picture, in the middle of its box", () => {
	const box = { height: 470, width: 450 };
	expect(insideBox(1440, 900, box)).toEqual({
		height: 281,
		left: 0,
		top: 94,
		width: 450,
	});
	expect(insideBox(250, 750, box)).toEqual({
		height: 470,
		left: 146,
		top: 0,
		width: 157,
	});
});
