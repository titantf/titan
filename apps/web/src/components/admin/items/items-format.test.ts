// The pill of an item in the staff list.
import { describe, expect, test } from "bun:test";

import { stateInfo } from "./items-format";

const label = (
	state: "hidden" | "retired" | "shop",
	saleWindow: "ended" | "on" | "soon",
	sale = 0
) => stateInfo({ sale, saleWindow, state }).label;

describe("the pill of an item", () => {
	test("in the shop, on sale, hidden and retired", () => {
		expect(label("shop", "on")).toBe("In the shop");
		expect(label("shop", "on", 0.25)).toBe("On sale, 25% off");
		expect(label("hidden", "on")).toBe("Hidden");
		expect(label("retired", "ended")).toBe("Retired");
	});

	test("outside its first and last day it says so, whatever its sale", () => {
		expect(label("hidden", "ended", 0.25)).toBe("No longer sold");
		expect(label("hidden", "soon")).toBe("Not sold yet");
	});
});
