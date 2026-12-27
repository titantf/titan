/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { tabBarHeight } from "./tab-bar";

describe("tabBarHeight", () => {
	test("normal and small text keep the standard height", () => {
		expect(tabBarHeight(0, 1)).toBe(49);
		expect(tabBarHeight(24, 0.85)).toBe(73);
	});

	test("large text adds room for the taller name", () => {
		expect(tabBarHeight(24, 1.3)).toBe(78);
		expect(tabBarHeight(24, 2)).toBe(87);
	});
});
