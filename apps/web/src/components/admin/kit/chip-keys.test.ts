import { describe, expect, test } from "bun:test";

import { chipForKey, chipTabStop } from "./chip-keys";

const OPTIONS = [{ value: "open" }, { value: "closed" }, { value: "all" }];

describe("the keys of a row of chips", () => {
	test("the arrows go one chip on and join up at the ends", () => {
		expect(chipForKey("ArrowRight", 0, 3)).toBe(1);
		expect(chipForKey("ArrowDown", 2, 3)).toBe(0);
		expect(chipForKey("ArrowLeft", 1, 3)).toBe(0);
		expect(chipForKey("ArrowUp", 0, 3)).toBe(2);
	});

	test("Home and End go to the ends", () => {
		expect(chipForKey("Home", 2, 3)).toBe(0);
		expect(chipForKey("End", 0, 3)).toBe(2);
	});

	test("every other key is left alone", () => {
		expect(chipForKey("Tab", 1, 3)).toBeNull();
		expect(chipForKey("a", 1, 3)).toBeNull();
		expect(chipForKey("Enter", 1, 3)).toBeNull();
	});
});

test("Tab stops at the picked chip, or at the first while none is", () => {
	expect(chipTabStop(OPTIONS, "closed")).toBe(1);
	expect(chipTabStop(OPTIONS, "gone")).toBe(0);
});
