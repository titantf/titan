/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { givenFor, NO_PICKS, picksFor } from "./trade-picks";

type Want = Parameters<typeof givenFor>[0];

const want = (copies: string[], picked: string[]) =>
	({
		copies: copies.map((inventoryItemId) => ({ inventoryItemId })),
		item: { id: "hat" },
		picked,
	}) as unknown as Want;

describe("the copies given in a trade", () => {
	test("the default until the viewer picks", () => {
		expect(givenFor(want(["a", "b"], ["a"]), {})).toEqual(["a"]);
	});

	test("the viewer's pick goes before the default", () => {
		expect(givenFor(want(["a", "b"], ["a"]), { hat: ["b"] })).toEqual(["b"]);
		expect(givenFor(want(["a", "b"], ["a"]), { hat: [] })).toEqual([]);
	});

	test("a picked copy that is gone is not given", () => {
		expect(givenFor(want(["a"], ["a"]), { hat: ["gone"] })).toEqual([]);
	});

	test("the picks of one listing do not count for the next", () => {
		const picks = { byItem: { hat: ["b"] }, listingId: "first" };
		expect(picksFor(picks, "first")).toEqual({ hat: ["b"] });
		expect(picksFor(picks, "second")).toEqual({});
		expect(picksFor(NO_PICKS, "first")).toEqual({});
	});
});
