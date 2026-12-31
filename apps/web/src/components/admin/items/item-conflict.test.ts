// What a save says it replaces, and what a refused one says is stored now.
import { expect, test } from "bun:test";

import { ApiError } from "@/lib/api-client";

import { seenValues, storedMeanwhile } from "./item-conflict";

test("a save names the loaded value of every changed field", () => {
	expect(
		seenValues([
			{ after: 700, before: 500, field: "price" },
			{ after: true, before: false, field: "featured" },
		])
	).toEqual({ featured: false, price: 500 });
});

test("only the refusal for a changed item says what is stored now", () => {
	const stored = { price: 700 };
	expect(
		storedMeanwhile(new ApiError(409, "ITEM_CHANGED", "Changed", { stored }))
	).toEqual(stored);
	expect(
		storedMeanwhile(new ApiError(409, "ITEM_CONFIRM_FREE", "Confirm", {}))
	).toBeNull();
	expect(storedMeanwhile(new Error("offline"))).toBeNull();
});
