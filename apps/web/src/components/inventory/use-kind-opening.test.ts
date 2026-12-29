/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { firstToOpen, kindOpening, nextOfKind } from "./use-kind-opening";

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

	test("Open another leaves a favourite alone while a plain one is left (#4678)", () => {
		const loved = { ...row("a1", "rare"), favourite: true };
		const kinds = [{ count: 3, itemId: "rare" }];
		const items = [loved, row("a2", "rare"), row("a3", "rare")];
		expect(nextOfKind("rare", { items, kinds }, new Set(["a2"]))).toEqual({
			pick: { ids: ["a3"] },
			reelChestId: "a3",
		});
		// Only the favourite is drawn: the server picks, it knows the other pages.
		expect(nextOfKind("rare", { items: [loved], kinds }, new Set())).toEqual({
			pick: { count: 1, itemId: "rare" },
			reelChestId: "a1",
		});
		expect(firstToOpen(items, "rare")?.id).toBe("a2");
	});

	test("Open another after a number of any kind takes any kind (#4678)", () => {
		const list = {
			items: [
				{ ...row("e1", "epic"), favourite: true },
				row("e2", "epic"),
				row("a1", "rare"),
			],
			kinds: [
				{ count: 2, itemId: "epic" },
				{ count: 1, itemId: "rare" },
			],
		};
		expect(nextOfKind(undefined, list, new Set(["e2"]))).toEqual({
			pick: { ids: ["a1"] },
			reelChestId: "a1",
		});
		expect(
			nextOfKind(undefined, { items: [], kinds: [] }, new Set())
		).toBeUndefined();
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
