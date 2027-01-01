// HTTP-level checks of GET /api/market/pulse (the header facts, the ticker
// of recent sales and the shelves) and of the list following the market once
// its cache is dropped. The market it looks at is ./browse-fixture.ts.
import { describe, expect, test } from "bun:test";
import type { MarketPulse } from "@hype/contracts/market-browse";
import { PULSE_SHELF_LIMIT } from "@hype/contracts/market-browse-limits";

import {
	browse,
	dropMarketCache,
	get,
	MarketListingModel,
	names,
	StoreItemModel,
	setupMarketFixture,
} from "./browse-fixture";

const fx = setupMarketFixture();

async function pulse(): Promise<MarketPulse> {
	const res = await get("/pulse");
	expect(res.status).toBe(200);
	return (await res.json()) as MarketPulse;
}

describe("GET /pulse", () => {
	test("needs no session and is publicly cacheable", async () => {
		const res = await get("/pulse");
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toContain("public");
	});

	test("a session changes nothing", async () => {
		const signedIn = await get("/pulse", fx().viewer);
		expect(signedIn.status).toBe(200);
		expect(await signedIn.json()).toEqual(await pulse());
	});

	test("facts count what is live", async () => {
		// 6 active listings of 4 items; 4 sales in the last day (one an item
		// trade, one between the same two players again); 1 open order that has
		// not expired.
		expect((await pulse()).facts).toEqual({
			forSale: 6,
			items: 4,
			openOrders: 1,
			sold24h: 4,
		});
	});

	test("the ticker is the newest credit sales, nobody's name", async () => {
		const body = await pulse();
		expect(body.ticker.map((s) => [s.item.name, s.price])).toEqual([
			["Alpha Trail", 400],
			["Alpha Trail", 600],
			["Alpha Trail", 9000],
			["Beta Tag", 1900],
			["Alpha Trail", 300],
		]);
		expect(body.ticker[0]).toMatchObject({ approximate: false });
		const text = JSON.stringify(body);
		expect(text).not.toContain("buyerId");
		expect(text).not.toContain("sellerId");
		expect(text).not.toContain(fx().seller.id);
		expect(text).not.toContain(fx().seller.steamId);
	});

	test("just listed: the newest listings, no price on one that asks for items", async () => {
		const body = await pulse();
		expect(
			body.justListed.map((l) => [l.item.name, l.price, l.forItems])
		).toEqual([
			["Delta Trail", null, true],
			["Alpha Trail", 300, false],
			["Delta Trail", 100, false],
			["Gamma Dye", null, true],
			["Alpha Trail", 500, false],
			["Beta Tag", 2000, false],
		]);
	});

	test("most traded today: credit sales of the last 24 hours that count", async () => {
		const { mostTraded } = await pulse();
		expect(mostTraded).toHaveLength(1);
		expect(mostTraded[0]).toMatchObject({
			median24h: 500,
			minPrice: 300,
			volume24h: 2,
		});
		expect(mostTraded[0]?.item.name).toBe("Alpha Trail");
	});

	test("wanted: the highest open buy order per item, expired ones left out", async () => {
		const { wanted } = await pulse();
		expect(wanted).toHaveLength(1);
		expect(wanted[0]).toMatchObject({
			minPrice: 2000,
			topOrder: 1500,
			wanted: 2,
		});
		expect(wanted[0]?.item.name).toBe("Beta Tag");
	});

	test("an item switched off for the Market is not just listed or wanted", async () => {
		const setMarketable = async (isMarketable: boolean) => {
			await StoreItemModel.updateOne({ _id: fx().beta }, { isMarketable });
			dropMarketCache();
		};
		await setMarketable(false);
		try {
			const body = await pulse();
			expect(body.justListed.map((l) => l.item.name)).not.toContain("Beta Tag");
			// Its order stays open until it ends, but nobody can sell into it.
			expect(body.facts.openOrders).toBe(1);
			expect(body.wanted).toEqual([]);
		} finally {
			await setMarketable(true);
		}
	});

	test("the newest listings are of a switched-off item: the next ones are just listed", async () => {
		const { beta, seller } = fx();
		const newest = await MarketListingModel.insertMany(
			Array.from({ length: PULSE_SHELF_LIMIT }, () => ({
				itemId: beta,
				price: 1200,
				sellerId: seller.id,
			}))
		);
		dropMarketCache();
		try {
			// On sale they fill the shelf, and it shows no more than its limit.
			expect((await pulse()).justListed.map((l) => l.item.name)).toEqual(
				new Array(PULSE_SHELF_LIMIT).fill("Beta Tag")
			);
			await StoreItemModel.updateOne({ _id: beta }, { isMarketable: false });
			dropMarketCache();
			expect((await pulse()).justListed.map((l) => l.item.name)).toEqual([
				"Delta Trail",
				"Alpha Trail",
				"Delta Trail",
				"Gamma Dye",
				"Alpha Trail",
			]);
		} finally {
			await StoreItemModel.updateOne({ _id: beta }, { isMarketable: true });
			await MarketListingModel.deleteMany({
				_id: { $in: newest.map((l) => l._id) },
			});
			dropMarketCache();
		}
	});
});

describe("the list follows the market", () => {
	test("a new listing shows once the market cache is dropped", async () => {
		await MarketListingModel.create({
			itemId: fx().beta,
			price: 1200,
			sellerId: fx().seller.id,
		});
		// Listing writes of the market package clear this prefix themselves.
		dropMarketCache();
		const page = await browse("q=beta");
		expect(page.items[0]).toMatchObject({ count: 2, minPrice: 1200 });
		expect(names(await browse())[0]).toBe("Beta Tag");
		const body = await pulse();
		expect(body.facts.forSale).toBe(7);
		expect(body.justListed[0]).toMatchObject({ forItems: false, price: 1200 });
	});
});
