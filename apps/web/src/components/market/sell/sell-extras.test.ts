/// <reference types="bun" />
// "A buyer is waiting at $5" is about one copy. Picking another copy used to
// keep that sentence, and its price, for an item nobody had offered $5 for.
import { describe, expect, test } from "bun:test";

import { offerFor } from "./sell-extras";

describe("offerFor", () => {
	const asked = { cents: 500, copyId: "scattergun" };

	test("holds for the copy the seller was asked about", () => {
		expect(offerFor(asked, "scattergun")).toBe(500);
	});

	test("is gone for another copy, no copy, or no question", () => {
		expect(offerFor(asked, "bat")).toBeNull();
		expect(offerFor(asked, undefined)).toBeNull();
		expect(offerFor(null, "scattergun")).toBeNull();
		expect(offerFor(null, undefined)).toBeNull();
	});
});
