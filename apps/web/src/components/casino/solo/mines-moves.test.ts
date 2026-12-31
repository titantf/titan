/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	faceOf,
	lastOpened,
	ringFrom,
	tileAfterKey,
	tileLabel,
} from "./mines-moves";

const OPEN = { gems: [7, 3], hit: null, layout: null };
const LOST = { gems: [7, 3], hit: 12, layout: [12, 20] };

describe("faceOf", () => {
	test("shows only opened tiles while the round is open", () => {
		expect(faceOf(3, OPEN)).toBe("gem");
		expect(faceOf(12, OPEN)).toBeNull();
	});

	test("shows every tile when the round is over", () => {
		expect(faceOf(12, LOST)).toBe("mine");
		expect(faceOf(20, LOST)).toBe("mine");
		expect(faceOf(0, LOST)).toBe("gem");
	});
});

test("a screen reader hears place and content", () => {
	expect(tileLabel(3, OPEN)).toBe("Row 1, column 4: gem number 2");
	expect(tileLabel(12, OPEN)).toBe("Row 3, column 3: face down");
	expect(tileLabel(12, LOST)).toBe("Row 3, column 3: the mine you hit");
	expect(tileLabel(20, LOST)).toBe("Row 5, column 1: mine, not opened");
});

test("the arrow keys stop at the edges", () => {
	expect(tileAfterKey(0, "ArrowLeft")).toBe(0);
	expect(tileAfterKey(0, "ArrowRight")).toBe(1);
	expect(tileAfterKey(4, "ArrowRight")).toBe(4);
	expect(tileAfterKey(22, "ArrowDown")).toBe(22);
	expect(tileAfterKey(22, "ArrowUp")).toBe(17);
	expect(tileAfterKey(7, "Home")).toBe(5);
	expect(tileAfterKey(7, "End")).toBe(9);
	expect(tileAfterKey(7, "Enter")).toBeNull();
});

test("the ripple starts at the tile opened last", () => {
	expect(lastOpened(LOST)).toBe(12);
	expect(lastOpened(OPEN)).toBe(3);
	expect(lastOpened({ gems: [], hit: null, layout: null })).toBe(12);
	expect([12, 6, 0, 24, 14].map((tile) => ringFrom(12, tile))).toEqual([
		0, 1, 2, 2, 2,
	]);
});
