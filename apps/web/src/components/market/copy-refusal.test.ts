/// <reference types="bun" />
import { expect, test } from "bun:test";

import { copyRefusal } from "./copy-refusal";

const copy = { favourite: false, item: {} };

test("a plain copy can go", () => {
	expect(copyRefusal(copy, "listed")).toBeNull();
	expect(copyRefusal({ ...copy, item: { wrap: null } }, "listed")).toBeNull();
});

test("a wrapped present is unwrapped first (#5321)", () => {
	const present = { ...copy, item: { wrap: { by: null } } };
	expect(copyRefusal(present, "listed")).toBe(
		"A wrapped present cannot be listed. Unwrap it first."
	);
	expect(copyRefusal(present, "auctioned")).toBe(
		"A wrapped present cannot be auctioned. Unwrap it first."
	);
});

test("a favourite, and an item with its own rule, say why", () => {
	expect(copyRefusal({ ...copy, favourite: true }, "auctioned")).toBe(
		"Favourited items cannot be auctioned. Unfavourite it first."
	);
	expect(
		copyRefusal({ ...copy, refusals: { market: "Not for sale." } }, "listed")
	).toBe("Not for sale.");
});
