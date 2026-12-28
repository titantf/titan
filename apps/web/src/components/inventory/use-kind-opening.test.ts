/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { kindOpening, nextOfKind } from "./use-kind-opening";

const row = (id: string, itemId: string) => ({ id, itemId });

describe("opening from a chest's inspect window", () => {
	test("one opens that very chest, several open its kind", () => {
		const chest = row("a1", "rare");
		expect(kindOpening(chest, 1)).toEqual({
			pick: { ids: ["a1"] },
			reelChestId: "a1",
		});
		expect(kindOpening(chest, 25)).toEqual({
			pick: { count: 25, itemId: "rare" },
			reelChestId: "a1",
		});
	});

	test("Open another stays with the kind and skips what was just opened", () => {
		const list = {
			items: [row("e1", "epic"), row("a1", "rare"), row("a2", "rare")],
			kinds: [
				{ count: 1, itemId: "epic" },
				{ count: 2, itemId: "rare" },
			],
		};
		expect(nextOfKind("rare", list, new Set(["a1"]))).toEqual({
			pick: { ids: ["a2"] },
			reelChestId: "a2",
		});
		expect(nextOfKind("other", list, new Set())).toBeUndefined();
	});

	test("a Time Capsule that is still sealed is not offered (#4272)", () => {
		const inDays = (days: number) =>
			new Date(Date.now() + days * 86_400_000).toISOString();
		const sealed = { ...row("s1", "capsule"), opensAt: inDays(3) };
		const ready = { ...row("r1", "capsule"), opensAt: inDays(-1) };
		expect(
			nextOfKind(
				"capsule",
				{
					items: [sealed, ready],
					kinds: [{ count: 1, itemId: "capsule" }],
				},
				new Set()
			)
		).toEqual({ pick: { ids: ["r1"] }, reelChestId: "r1" });
		expect(
			nextOfKind("capsule", { items: [sealed], kinds: [] }, new Set())
		).toBeUndefined();
	});

	test("a kind past the drawn page opens by count, without a reel", () => {
		const list = {
			items: [row("e1", "epic")],
			kinds: [{ count: 9, itemId: "rare" }],
		};
		expect(nextOfKind("rare", list, new Set())).toEqual({
			pick: { count: 1, itemId: "rare" },
		});
	});
});
