// Which items with "gift" in their function are money. Gift cards and passes
// are; the Giftapult (#276) is a consumable that is traded and sold back like
// the Medal Shower. No shop sells it: it gives a random chest (#1770). Neither
// is a mini hat with "gift" in its slug: the shop sells it like the others.
import { describe, expect, test } from "bun:test";

import { isAllowedTarget } from "../chemistry/targets";
import { DROP_EXCLUDED_FUNCTION_RE, isSellable } from "../inventory/catalog";
import { GIFT_WRAP } from "../inventory/gift-wrap-item";
import { MINI_HAT_ITEMS } from "../inventory/mini-hat-items";
import { RED_PACKET_ITEM } from "../inventory/red-packet";
import { GIFTAPULT } from "../inventory/released-items";
import { giftBlockReason, isCurrencyLike } from "../market/tradable";
import {
	giftCardFilter,
	isGiftCard,
	isShopItem,
	NO_DEAL_FUNCTION,
	type StoreItemLean,
	shopCatalogFilter,
} from "./items";
import { isValueItem } from "./supply/offer-items";

const GIFT = /gift(?!apult|ing_man)/iu;

const lean = (item: object) => item as StoreItemLean;
const GIFT_CARD = {
	function: "Item_Gift25",
	name: "Gift Card",
	price: 2500,
	quality: "Rare",
	type: "Miscellaneous",
};

describe("the Giftapult is not a gift card (#276)", () => {
	test("neither the shop nor the gift shop sells it", () => {
		expect(isShopItem(lean(GIFTAPULT))).toBe(false);
		expect(isGiftCard(lean(GIFTAPULT))).toBe(false);
	});

	test("it is on neither the shop's list nor the gift card list", () => {
		const excluded = shopCatalogFilter.$nor.some(
			({ function: rule }) =>
				rule instanceof RegExp && rule.test(GIFTAPULT.function)
		);
		expect(excluded).toBe(true);
		expect(giftCardFilter.$and.at(0)?.function).toEqual(GIFT);
	});

	test("it can be traded, given and sold back", () => {
		expect(isCurrencyLike(GIFTAPULT)).toBe(false);
		expect(giftBlockReason(GIFTAPULT)).toBeNull();
		expect(isSellable(GIFTAPULT)).toBe(true);
	});

	test("deals, daily drops and offers do not take it for money (#2019)", () => {
		expect(NO_DEAL_FUNCTION.test(GIFTAPULT.function)).toBe(false);
		expect(isValueItem(GIFTAPULT)).toBe(false);
		for (const fn of ["Item_Gift25", "Item_GiftPlus", "Item_EXPPack500"]) {
			expect(NO_DEAL_FUNCTION.test(fn)).toBe(true);
			expect(isValueItem({ function: fn })).toBe(true);
		}
	});

	test("gift cards keep their own rules", () => {
		expect(isShopItem(lean(GIFT_CARD))).toBe(false);
		expect(isGiftCard(lean(GIFT_CARD))).toBe(true);
		expect(isCurrencyLike(GIFT_CARD)).toBe(true);
		expect(isSellable(GIFT_CARD)).toBe(false);
	});
});

describe("a mini hat is never a gift card", () => {
	test("Gifting Man From Gifting Land is one of them", () => {
		expect(MINI_HAT_ITEMS.map((hat) => hat.function)).toContain("gifting_man");
	});

	test("the shop sells every one, the gift shop none", () => {
		for (const hat of MINI_HAT_ITEMS) {
			expect([hat.name, isShopItem(lean(hat))]).toEqual([hat.name, true]);
			expect([hat.name, isGiftCard(lean(hat))]).toEqual([hat.name, false]);
		}
	});

	test("each can be given, asked for, sold back, dropped and crafted", () => {
		for (const hat of MINI_HAT_ITEMS) {
			expect({
				allowed: isAllowedTarget(hat),
				blocked: giftBlockReason(hat),
				currency: isCurrencyLike(hat),
				deal: !NO_DEAL_FUNCTION.test(hat.function),
				dropped: !DROP_EXCLUDED_FUNCTION_RE.test(hat.function),
				name: hat.name,
				sellable: isSellable(hat),
				value: isValueItem(hat),
			}).toEqual({
				allowed: true,
				blocked: null,
				currency: false,
				deal: true,
				dropped: true,
				name: hat.name,
				sellable: true,
				value: false,
			});
		}
	});
});

test("the red packet and the Gift Wrap have catalogue ids of their own", () => {
	// The same id kept whichever came second out of the catalogue.
	expect(RED_PACKET_ITEM.legacyId).not.toBe(GIFT_WRAP.legacyId);
});
