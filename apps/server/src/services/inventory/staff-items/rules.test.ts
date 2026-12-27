// Rules of a staff item edit, without the database: every field against
// every role, slot and type, levels, the free-price and owned-copies
// confirmations and the reason. Function formats per kind are in
// function-formats.test.ts.
import { describe, expect, test } from "bun:test";

import {
	STAFF_ITEM_DEFAULTS,
	STAFF_ITEM_FIELDS,
	type StaffItemFieldKey,
	type StaffItemValues,
} from "@hype/contracts/staff-item-registry";

import type { StaffItemError } from "./rules";
import {
	ALL_CONFIRMED,
	attempt,
	BASE,
	codeOf,
	singleChange,
} from "./rules.fixtures";

describe("field permissions", () => {
	const ADMIN_FIELDS: StaffItemFieldKey[] = [
		"name",
		"description",
		"image",
		"typeCustom",
		"featured",
	];

	test("the registry marks exactly the presentation fields for admins", () => {
		expect(
			STAFF_ITEM_FIELDS.filter((f) => f.minRole === "admin")
				.map((f) => f.key)
				.sort()
		).toEqual([...ADMIN_FIELDS].sort());
	});

	for (const field of STAFF_ITEM_FIELDS) {
		const change = { ...singleChange(field.key), flags: ALL_CONFIRMED };
		const adminMay = ADMIN_FIELDS.includes(field.key);

		test(`${field.key}: admin ${adminMay ? "may" : "may not"} change it, root may`, () => {
			expect(codeOf(() => attempt(change))).toBe("ok");
			expect(codeOf(() => attempt({ ...change, isRoot: false }))).toBe(
				adminMay ? "ok" : "403 ITEM_FIELD_FORBIDDEN"
			);
		});
	}

	test("an owner-only field hidden among allowed ones is still refused", () => {
		const run = () =>
			attempt({
				flags: ALL_CONFIRMED,
				isRoot: false,
				set: { description: "fine", name: "Fine", price: 1 },
			});
		expect(codeOf(run)).toBe("403 ITEM_FIELD_FORBIDDEN");
		try {
			run();
		} catch (error) {
			expect((error as StaffItemError).details).toEqual({ fields: ["price"] });
		}
	});

	test("sending an owner-only field with its current value is not a change", () => {
		expect(
			codeOf(() =>
				attempt({ isRoot: false, set: { name: "Fine", price: BASE.price } })
			)
		).toBe("ok");
	});
});

describe("slot, type, quality and levels", () => {
	test("the slot must exist and take the item's type", () => {
		const call = { ...BASE, type: "Battle Call" };
		expect(
			codeOf(() => attempt({ before: call, set: { loadoutSlot: 6 } }))
		).toBe("ok");
		expect(
			codeOf(() => attempt({ before: call, set: { loadoutSlot: 9999 } }))
		).toBe("400 ITEM_SLOT_UNKNOWN");
		expect(
			codeOf(() => attempt({ before: call, set: { loadoutSlot: 3 } }))
		).toBe("400 ITEM_SLOT_TYPE_MISMATCH");
		expect(codeOf(() => attempt({ set: { loadoutSlot: 6 } }))).toBe(
			"400 ITEM_SLOT_TYPE_MISMATCH"
		);
	});

	test("changing the type re-checks the slot the item already has", () => {
		const before = { ...BASE, loadoutSlot: 6, type: "Battle Call" };
		expect(codeOf(() => attempt({ before, set: { type: "Trail" } }))).toBe(
			"400 ITEM_SLOT_TYPE_MISMATCH"
		);
		expect(
			codeOf(() => attempt({ before, set: { loadoutSlot: 16, type: "Trail" } }))
		).toBe("ok");
	});

	test("unknown type and quality are refused", () => {
		expect(codeOf(() => attempt({ set: { type: "Spaceship" } }))).toBe(
			"400 ITEM_TYPE_UNKNOWN"
		);
		expect(codeOf(() => attempt({ set: { quality: "Shiny" } }))).toBe(
			"400 ITEM_QUALITY_UNKNOWN"
		);
		expect(codeOf(() => attempt({ set: { name: "   " } }))).toBe(
			"400 ITEM_NAME_REQUIRED"
		);
	});

	test("a collectable quality never goes on a usable item (#821)", () => {
		const nuke = { ...BASE, function: "Item_Nuke", type: "Consumable" };
		expect(
			codeOf(() => attempt({ before: nuke, set: { quality: "Titanium" } }))
		).toBe("400 ITEM_COLLECTABLE_USABLE");
		expect(
			codeOf(() => attempt({ before: nuke, set: { quality: "Holy" } }))
		).toBe("400 ITEM_COLLECTABLE_USABLE");
		expect(
			codeOf(() =>
				attempt({
					before: { ...BASE, quality: "Titanium" },
					set: { function: "Item_Refund" },
				})
			)
		).toBe("400 ITEM_COLLECTABLE_USABLE");
		// A kept item may be Titanium; a standalone Sacred item stays usable.
		expect(codeOf(() => attempt({ set: { quality: "Titanium" } }))).toBe("ok");
		expect(
			codeOf(() => attempt({ before: nuke, set: { quality: "Sacred" } }))
		).toBe("ok");
		// Other edits to an old collectable consumable still go through.
		expect(
			codeOf(() =>
				attempt({
					before: { ...nuke, quality: "Titanium" },
					set: { description: "Old copy" },
				})
			)
		).toBe("ok");
	});

	test("levels: 0 to 100, minimum not above maximum", () => {
		expect(codeOf(() => attempt({ set: { maxLevel: 5, minLevel: 6 } }))).toBe(
			"400 ITEM_LEVELS_INVALID"
		);
		expect(codeOf(() => attempt({ set: { maxLevel: 101 } }))).toBe(
			"400 ITEM_LEVELS_INVALID"
		);
		expect(codeOf(() => attempt({ set: { maxLevel: 100, minLevel: 1 } }))).toBe(
			"ok"
		);
	});
});

describe("price, confirmations and reason", () => {
	const reason = { reason: "seasonal sale" };

	test("price: whole cents, 0 to the cap", () => {
		expect(codeOf(() => attempt({ set: { price: 10.5 } }))).toBe(
			"400 ITEM_PRICE_INVALID"
		);
		expect(codeOf(() => attempt({ set: { price: 100_000_001 } }))).toBe(
			"400 ITEM_PRICE_INVALID"
		);
		expect(codeOf(() => attempt({ set: { price: -1 } }))).toBe(
			"400 ITEM_PRICE_INVALID"
		);
		expect(codeOf(() => attempt({ set: { price: 100_000_000 } }))).toBe("ok");
	});

	test("a sale ends after it starts, and needs neither moment (#312)", () => {
		const set = (saleStartsAt: number, saleEndsAt: number) => () =>
			attempt({ set: { saleEndsAt, saleStartsAt } });
		expect(codeOf(set(2000, 1000))).toBe("400 ITEM_SALE_WINDOW_INVALID");
		expect(codeOf(set(2000, 2000))).toBe("400 ITEM_SALE_WINDOW_INVALID");
		expect(codeOf(set(1000, 2000))).toBe("ok");
		expect(codeOf(set(1000, 0))).toBe("ok");
		expect(codeOf(set(0, 1000))).toBe("ok");
	});

	test("a price of 0 on a priced item needs confirmFree", () => {
		expect(codeOf(() => attempt({ flags: reason, set: { price: 0 } }))).toBe(
			"409 ITEM_CONFIRM_FREE"
		);
		expect(
			codeOf(() =>
				attempt({ flags: { ...reason, confirmFree: true }, set: { price: 0 } })
			)
		).toBe("ok");
	});

	test("a sale that makes the item free needs confirmFree", () => {
		expect(codeOf(() => attempt({ flags: reason, set: { sale: 1 } }))).toBe(
			"409 ITEM_CONFIRM_FREE"
		);
		expect(
			codeOf(() => attempt({ flags: reason, set: { price: 1, sale: 0.6 } }))
		).toBe("409 ITEM_CONFIRM_FREE");
		expect(codeOf(() => attempt({ flags: reason, set: { sale: 0.5 } }))).toBe(
			"ok"
		);
	});

	test("no sale on what is always sold at the full price (#2214)", () => {
		const onSale = (fn: string) =>
			codeOf(() =>
				attempt({
					before: { ...BASE, function: fn },
					flags: reason,
					set: { sale: 0.25 },
				})
			);
		expect(onSale("Item_Gift5")).toBe("400 ITEM_SALE_NOT_APPLIED");
		expect(onSale("Item_ExpPack1")).toBe("ok");
		// An old sale never blocks another change, or its own end.
		const before = { ...BASE, function: "Item_Gift5", sale: 0.25 };
		expect(
			codeOf(() => attempt({ before, flags: reason, set: { name: "Card" } }))
		).toBe("ok");
		expect(
			codeOf(() => attempt({ before, flags: reason, set: { sale: 0 } }))
		).toBe("ok");
	});

	test("a new item may start at price 0 (hidden) without a confirmation", () => {
		expect(
			codeOf(() =>
				attempt({
					before: STAFF_ITEM_DEFAULTS,
					creating: true,
					flags: reason,
					set: { name: "Fresh" },
				})
			)
		).toBe("ok");
	});

	test("function and trade flags of an owned item need confirmOwned, with the count", () => {
		const owned = { copies: 240, players: 31 };
		for (const set of [
			{ function: "Item_Refund" },
			{ isGiftable: false },
			{ isMarketable: false },
			{ isTradable: false },
		]) {
			const run = () => attempt({ flags: reason, owned, set });
			expect(codeOf(run)).toBe("409 ITEM_CONFIRM_OWNED");
			try {
				run();
			} catch (error) {
				expect((error as StaffItemError).details).toMatchObject({
					ownedCopies: 240,
					ownedPlayers: 31,
				});
			}
			expect(
				codeOf(() =>
					attempt({ flags: { ...reason, confirmOwned: true }, owned, set })
				)
			).toBe("ok");
		}
		// Nobody owns it, or the field is not one of those: no confirmation.
		expect(
			codeOf(() => attempt({ flags: reason, set: { isTradable: false } }))
		).toBe("ok");
		expect(
			codeOf(() => attempt({ flags: reason, owned, set: { price: 900 } }))
		).toBe("ok");
	});

	test("price, sale, function, fail chance, quality and trade flags need a reason", () => {
		for (const field of STAFF_ITEM_FIELDS) {
			const change = {
				...singleChange(field.key),
				flags: { confirmFree: true, confirmOwned: true },
			};
			expect([field.key, codeOf(() => attempt(change))]).toEqual([
				field.key,
				field.needsReason ? "400 REASON_REQUIRED" : "ok",
			]);
		}
		expect(
			STAFF_ITEM_FIELDS.filter((f) => f.needsReason)
				.map((f): string => f.key)
				.sort()
		).toEqual(
			[
				"currency",
				"currencyPrice",
				"failChance",
				"function",
				"isGiftable",
				"isMarketable",
				"isTradable",
				"price",
				"quality",
				"sale",
			].sort()
		);
		expect(
			codeOf(() => attempt({ flags: { reason: "ab" }, set: { price: 900 } }))
		).toBe("400 REASON_REQUIRED");
	});

	test("a new item starts tradable, marketable and giftable (#530)", () => {
		expect(STAFF_ITEM_DEFAULTS).toMatchObject({
			isGiftable: true,
			isMarketable: true,
			isTradable: true,
			price: 0,
		});
	});

	test("only the owner role makes an item with a switch off", () => {
		const create = (isRoot: boolean, set: Partial<StaffItemValues>) => () =>
			attempt({
				before: STAFF_ITEM_DEFAULTS,
				creating: true,
				flags: reason,
				isRoot,
				set: { name: "Fresh", ...set },
			});
		// The switches as they start are no change, also when they are sent.
		expect(codeOf(create(false, {}))).toBe("ok");
		expect(
			codeOf(
				create(false, {
					isGiftable: true,
					isMarketable: true,
					isTradable: true,
				})
			)
		).toBe("ok");
		for (const off of [
			{ isGiftable: false },
			{ isMarketable: false },
			{ isTradable: false },
		]) {
			expect(codeOf(create(false, off))).toBe("403 ITEM_FIELD_FORBIDDEN");
			expect(codeOf(create(true, off))).toBe("ok");
		}
	});

	test("creating an item always needs a reason", () => {
		expect(
			codeOf(() =>
				attempt({
					before: STAFF_ITEM_DEFAULTS,
					creating: true,
					flags: {},
					set: { name: "Fresh" },
				})
			)
		).toBe("400 REASON_REQUIRED");
	});
});

describe("fail chance", () => {
	const NUKE = { ...BASE, function: "Item_Nuke", type: "Consumable" };
	const set = (before: StaffItemValues, values: Partial<StaffItemValues>) =>
		codeOf(() => attempt({ before, set: values }));

	test("a new item never fails", () => {
		expect(STAFF_ITEM_DEFAULTS.failChance).toBe(0);
	});

	test("is a whole number from 0 to 100", () => {
		expect(set(NUKE, { failChance: 1 })).toBe("ok");
		expect(set(NUKE, { failChance: 100 })).toBe("ok");
		expect(set({ ...NUKE, failChance: 5 }, { failChance: 0 })).toBe("ok");
		for (const failChance of [-1, 101, 2.5, Number.NaN]) {
			expect(set(NUKE, { failChance })).toBe("400 ITEM_FAIL_CHANCE_INVALID");
		}
	});

	test("is refused on everything that is not an effect in game", () => {
		for (const [type, fn] of [
			["Consumable", "Item_GoldenKey"],
			["Consumable", "Item_StackOfChests"],
			["Chest", "Chest"],
			["Miscellaneous", "Item_Gift25"],
			["Miscellaneous", "Item_EXPPack500"],
		] as const) {
			expect(set({ ...BASE, function: fn, type }, { failChance: 5 })).toBe(
				"400 ITEM_FAIL_CHANCE_NOT_ALLOWED"
			);
		}
	});

	test("does not stay on an item that becomes something else", () => {
		expect(
			set({ ...NUKE, failChance: 5 }, { function: "Item_GoldenKey" })
		).toBe("400 ITEM_FAIL_CHANCE_NOT_ALLOWED");
	});
});
