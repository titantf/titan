import { describe, expect, test } from "bun:test";

import { featuredItemLabel } from "./featured-item-label";

describe("an item's name in the Featured items picker", () => {
	test("has no colour codes", () => {
		expect(
			featuredItemLabel({ name: "Name Tag: #3379852#3b9aab0#43bbd42#4bdeff1" })
		).toBe("Name Tag: 2021");
		expect(
			featuredItemLabel({ customName: "#42e0ffRe#70ffcfd", name: "Bat" })
		).toBe('"Red"');
	});

	test("keeps a # that is no colour", () => {
		expect(featuredItemLabel({ name: "#1 Fan" })).toBe("#1 Fan");
	});
});
