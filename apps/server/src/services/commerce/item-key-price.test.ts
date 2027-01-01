// What a key sells for in gems (#524): its own backpack.tf price, never less
// than in the shop, and nothing at all without a price young enough. The same
// price counts for items whose sellers ask for keys.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { Tf2ItemPriceModel } from "@hype/db";

import {
	KEY,
	loadItemPrices,
	PRICE_MAX_AGE_MS,
	saleKeyScrap,
} from "../tf2/prices/item-prices";
import { tradingDeps } from "../tf2/trading/live-deps";
import { key } from "../tf2/trading/testing/board";
import { withdrawPrice, withdrawStock } from "./item-stock";
import { setupTestDb } from "./test-helpers";
import {
	botConfig,
	botHolds,
	closeBotStock,
	KEY_SCRAP,
	openBotStock,
	setPrice,
} from "./testing/bot-stock";

setupTestDb("item-key-price");
afterAll(closeBotStock);

const DAY_MS = 86_400_000;
const A_KEY = { defindex: KEY } as const;

/** The gems the page asks for the bot's key; undefined when it is not offered. */
const keyGems = async (config = botConfig) =>
	(await withdrawStock(config)).items.find((item) => item.kind === "key")?.gems;

const keyForItems = async () =>
	await saleKeyScrap(await tradingDeps().catalog(), KEY_SCRAP);

beforeEach(async () => {
	await openBotStock();
	await botHolds([key("1")]);
});

describe("a key for gems", () => {
	test("costs what the market asks when the shop is cheaper", async () => {
		await setPrice(A_KEY, KEY_SCRAP + 100);
		expect(await keyGems()).toBe(withdrawPrice(KEY_SCRAP + 100));
	});

	test("never costs less than in the shop", async () => {
		await setPrice(A_KEY, KEY_SCRAP - 100);
		expect(await keyGems()).toBe(withdrawPrice(KEY_SCRAP));
	});

	test("is not offered without a price, or with an old one", async () => {
		expect(await keyGems()).toBeDefined();
		await setPrice(A_KEY, KEY_SCRAP, DAY_MS + 60_000);
		expect(await keyGems()).toBeUndefined();
		await Tf2ItemPriceModel.deleteMany({});
		expect(await keyGems()).toBeUndefined();
	});

	test("read once, it is shown while orders are closed, not sold", async () => {
		await Tf2ItemPriceModel.updateMany(
			{},
			{ $set: { saleHighs: [{ at: new Date(), scrap: KEY_SCRAP }] } }
		);
		expect(await keyGems()).toBeUndefined();
		const closed = {
			...botConfig,
			payouts: { ...botConfig.payouts, items: false },
		};
		expect(await keyGems(closed)).toBe(withdrawPrice(KEY_SCRAP));
	});
});

describe("a key beside a trade", () => {
	const REFINED = { defindex: 5002 } as const;

	test("has the market's price, and other items are measured in it", async () => {
		await setPrice(A_KEY, KEY_SCRAP + 100);
		const priceOf = await loadItemPrices([A_KEY, REFINED]);
		expect(priceOf(A_KEY)).toMatchObject({
			keyScrap: KEY_SCRAP + 100,
			scrap: KEY_SCRAP + 100,
			source: "shop",
		});
		expect(priceOf(A_KEY)?.updatedAt).toBeDefined();
		expect(priceOf(REFINED)?.keyScrap).toBe(KEY_SCRAP + 100);
	});

	test("has the shop's without a market price of the last 3 days", async () => {
		await setPrice(A_KEY, KEY_SCRAP + 100, PRICE_MAX_AGE_MS + 60_000);
		const priceOf = await loadItemPrices([A_KEY, REFINED]);
		expect(priceOf(A_KEY)).toMatchObject({
			keyScrap: KEY_SCRAP,
			listings: 0,
			scrap: KEY_SCRAP,
		});
		expect(priceOf(A_KEY)?.updatedAt).toBeUndefined();
		expect(priceOf(REFINED)?.keyScrap).toBe(KEY_SCRAP);
	});
});

describe("a key in the price of another item", () => {
	test("counts at the market's price, never under the shop's", async () => {
		await setPrice(A_KEY, KEY_SCRAP + 100);
		expect(await keyForItems()).toBe(KEY_SCRAP + 100);
		await setPrice(A_KEY, KEY_SCRAP - 100);
		expect(await keyForItems()).toBe(KEY_SCRAP);
	});

	test("without a price of the last 3 days there is no sale price", async () => {
		await setPrice(A_KEY, KEY_SCRAP, PRICE_MAX_AGE_MS + 60_000);
		expect(await keyForItems()).toBeNull();
		await Tf2ItemPriceModel.deleteMany({});
		expect(await keyForItems()).toBeNull();
	});
});
