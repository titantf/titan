// Nothing bought with credits, gems or money gives a random item or better
// odds on one (titantf/titan#1770). A new item that does so fails here until
// random-items.ts knows its function; every shop then refuses it. Lucky Coins
// are the only thing a chance may cost (game/economy/lucky-coins-free.test.ts).
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { CartItemModel, InventoryItemModel } from "@hype/db";

import { SEASONAL_CHESTS } from "../inventory/catalog";
import { LEGEND_EGG_ITEMS, RELEASED_ITEMS } from "../inventory/released-items";
import { addToCart, checkoutCart } from "./cart";
import { isShopItem, type StoreItemLean, shopCatalogFilter } from "./items";
import { givesRandomItem } from "./random-items";
import { buyItem } from "./shop";
import { dealBlock, dropBlock } from "./supply/daily-drop-pool";
import { assertOfferItems, bundleOf } from "./supply/offer-items";
import { buySupplyOffer } from "./supply/orders";
import { codeOf, key, makeOffer } from "./supply/supply-fixtures";
import { makeItem, makeUser, profileOf, setupTestDb } from "./test-helpers";

setDefaultTimeout(60_000);
setupTestDb("random_items");

/** Every item function that rolls an item, or makes a roll better. */
const RANDOM = [
	"Item_StackOfChests",
	"Item_BasketOfEggs",
	"Item_GoldenKey",
	"Item_Giftapult",
	"Item_MvMTourTicket",
	"Item_RoyalDelivery",
	"Chest",
	"Item_Chest2",
	"Chest_SupplyDrop_Fragment",
	"Chest_TimeCapsule",
	...Object.keys(SEASONAL_CHESTS),
];

const priced = (fn: string) =>
	({
		function: fn,
		name: "Test item",
		price: 500,
		quality: "Rare",
		type: "Consumable",
	}) as unknown as StoreItemLean;

const PROMISES_LOOT = /\b(?:chests?|crates?|loot)\b/iu;

/**
 * Their text may name a chest or loot, but they give no item: the pinata spills
 * gems, gold and XP badges, the magnet pulls in what already lies on the floor,
 * and a Cash Pack says that its run gives no star chests.
 */
const NO_ITEM_INSIDE = new Set([
	"Item_CashMagnet",
	"Item_MvMCashPack",
	"Item_MvMCashPackHuge",
	"Item_MvMCashPackJackpot",
	"Item_MvMCashPackLarge",
	"Item_Pinata",
]);

describe("which items give a random item", () => {
	test.each(RANDOM)("%s is on no shop's list", (fn) => {
		const item = priced(fn);
		expect(givesRandomItem(item)).toBe(true);
		expect(isShopItem(item)).toBe(false);
		expect(
			shopCatalogFilter.$nor.some(
				({ function: rule }) => rule instanceof RegExp && rule.test(fn)
			)
		).toBe(true);
		expect(dropBlock(item)).not.toBeNull();
		expect(dealBlock(item, 1_000_000)).not.toBeNull();
	});

	test("an item sold for gems is in the shop, so it is no daily drop (#233)", () => {
		const gems = {
			...priced(""),
			currency: "gems",
			currencyPrice: 20,
			image: "hat.webp",
			price: 0,
		};
		expect(dropBlock(gems)).toBe("Players can buy it in the shop");
		expect(bundleOf([gems])[0]?.buyable).toBe(true);
		// The deals are in credits.
		expect(dealBlock(gems, 1_000_000)).not.toBeNull();
	});

	test("ordinary items stay on sale", () => {
		for (const fn of ["", "Item_Nuke", "Item_MerasmusEgg", "Item_Pinata"]) {
			expect(isShopItem(priced(fn))).toBe(true);
		}
	});

	test("an Iconic item is never on sale, whatever its price (#299)", () => {
		const iconic = { ...priced(""), quality: "Iconic" };
		expect(isShopItem(iconic)).toBe(false);
		expect(shopCatalogFilter.$nor).toContainEqual({
			quality: { $in: ["Iconic"] },
		});
	});

	test("the Legend Eggs are on sale: their legend drops no items (#1974)", () => {
		for (const egg of LEGEND_EGG_ITEMS) {
			expect(isShopItem(priced(egg.function))).toBe(true);
			expect(givesRandomItem(priced(egg.function))).toBe(false);
		}
	});

	test("a released item whose text promises a chest or loot is one of them", () => {
		const missed = RELEASED_ITEMS.filter(
			(item) =>
				PROMISES_LOOT.test(item.description) &&
				!NO_ITEM_INSIDE.has(item.function) &&
				!givesRandomItem(item)
		);
		expect(missed.map((item) => item.name)).toEqual([]);
	});
});

const refused = async (buy: Promise<unknown>) =>
	codeOf(
		await buy.then(
			() => null,
			(error: unknown) => error
		)
	);

test("every way to buy one on the website is refused, and nothing is charged", async () => {
	const userId = await makeUser({ credits: 10_000, gems: 10_000 });
	const itemId = await makeItem({ function: "Item_StackOfChests" });
	const offerId = await makeOffer({ items: [{ itemId, quantity: 1 }] });

	expect(await refused(buyItem(userId, itemId, key()))).toBe("NOT_PURCHASABLE");
	expect(await refused(addToCart(userId, itemId))).toBe("NOT_PURCHASABLE");
	// A copy put in the cart while the shop still sold it.
	await CartItemModel.create({ itemId, userId });
	expect(await refused(checkoutCart(userId, key()))).toBe("CART_EMPTY");
	expect(await refused(assertOfferItems([{ itemId, quantity: 1 }], true))).toBe(
		"INVALID_ITEMS"
	);
	expect(
		await refused(
			buySupplyOffer(
				userId,
				offerId,
				{ currency: "credits", price: 500 },
				key()
			)
		)
	).toBe("OFFER_UNAVAILABLE");

	expect(await profileOf(userId)).toMatchObject({
		credits: 10_000,
		gems: 10_000,
	});
	expect(await InventoryItemModel.countDocuments({ userId })).toBe(0);
});
