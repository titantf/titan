/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { toggledIds } from "./wish-ids";

describe("a press on a heart", () => {
	test("puts a new wish on top", () => {
		expect(toggledIds(["a", "b"], "c", true)).toEqual(["c", "a", "b"]);
	});

	test("does not list an item twice", () => {
		expect(toggledIds(["a", "b"], "b", true)).toEqual(["b", "a"]);
	});

	test("takes a wish off, and leaves the list alone without it", () => {
		expect(toggledIds(["a", "b"], "a", false)).toEqual(["b"]);
		expect(toggledIds(["a"], "c", false)).toEqual(["a"]);
	});
});
