import { expect, test } from "bun:test";

import { mayPutUp } from "./views";

test("players put items up with their switch, and the test accounts while both are off (#5433)", () => {
	expect(mayPutUp({ auctions: true, houseAuctions: false })).toBe(true);
	expect(mayPutUp({ auctions: true, houseAuctions: true })).toBe(true);
	// The API answers here only for the two test accounts.
	expect(mayPutUp({ auctions: false, houseAuctions: false })).toBe(true);
	// Titan's own auctions are open to all, so they say nothing about the viewer.
	expect(mayPutUp({ auctions: false, houseAuctions: true })).toBe(false);
});
