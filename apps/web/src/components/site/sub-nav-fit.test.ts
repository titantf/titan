import { describe, expect, test } from "bun:test";

import { fitTabs } from "./sub-nav-fit";

/** Five tabs of 50 pixels: 266 with the space between them. */
const FIVE = [50, 50, 50, 50, 50];
const shown = (box: number, active: number) =>
	[...fitTabs({ active, box, more: 60, widths: FIVE })].sort();

describe("fitTabs", () => {
	test("with room for all there is nothing to put away", () => {
		expect(shown(266, 0)).toEqual([0, 1, 2, 3, 4]);
		expect(shown(900, 4)).toEqual([0, 1, 2, 3, 4]);
	});

	test("as many from the start as leave room for More", () => {
		expect(shown(265, 0)).toEqual([0, 1, 2]);
		expect(shown(222, 1)).toEqual([0, 1, 2]);
		expect(shown(221, 1)).toEqual([0, 1]);
	});

	test("the open tab stays, in the last place", () => {
		expect(shown(222, 4)).toEqual([0, 1, 4]);
		expect(shown(170, 3)).toEqual([0, 3]);
	});

	test("in the smallest box only the open tab is left", () => {
		expect(shown(40, 2)).toEqual([2]);
	});

	test("without an open tab it is the first ones", () => {
		expect(shown(222, -1)).toEqual([0, 1, 2]);
	});
});
