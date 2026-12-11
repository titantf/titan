import { describe, expect, test } from "bun:test";

import { placeSheet, settleSheet, sheetHeights } from "./sheet-snap";

const stops = sheetHeights(800);

describe("sheetHeights", () => {
	test("full leaves a gap at the top, half is about 60% of the screen", () => {
		expect(stops).toEqual({ full: 760, half: 480 });
	});

	test("a short screen (keyboard up) never puts half above full", () => {
		const short = sheetHeights(300);
		expect(short.half).toBeLessThanOrEqual(short.full);
	});
});

describe("settleSheet", () => {
	test("a slow release goes to the nearer stop", () => {
		expect(settleSheet(560, 0, stops)).toBe("half");
		expect(settleSheet(700, 0, stops)).toBe("full");
	});

	test("a flick down from full stops at half, not closed", () => {
		expect(settleSheet(740, 1.2, stops)).toBe("half");
	});

	test("a flick down at half closes it", () => {
		expect(settleSheet(480, 0.8, stops)).toBe("closed");
	});

	test("a flick up at half opens it to full", () => {
		expect(settleSheet(520, -1, stops)).toBe("full");
	});

	test("let go well below half, it closes", () => {
		expect(settleSheet(250, 0, stops)).toBe("closed");
		expect(settleSheet(350, 0, stops)).toBe("half");
	});
});

describe("placeSheet", () => {
	test("grows between the stops", () => {
		expect(placeSheet(600, stops)).toEqual({ height: 600, shift: 0 });
	});

	test("slides down below half", () => {
		expect(placeSheet(400, stops)).toEqual({ height: 480, shift: 80 });
	});

	test("gives only a fifth past full", () => {
		expect(placeSheet(860, stops)).toEqual({ height: 780, shift: 0 });
	});
});
