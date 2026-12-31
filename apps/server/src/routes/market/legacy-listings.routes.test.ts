// The Marketplace on listings exactly as the legacy import wrote them
// (production, 9 Dec 2026: every market_listings row without createdAt and
// updatedAt). GET /pulse, /listings/item/:ref, /items/:ref/listings and
// /listings/mine answered 500 (`createdAt.toISOString` of undefined); they
// must answer 200 and date such a listing by its ObjectId (the import time).
// GET /items/:ref, the item page's own read, needs no listing at all.
import { beforeAll, describe, expect, test } from "bun:test";
import type {
	ItemListings,
	Listing,
	MarketItemPage,
} from "@hype/contracts/market";
import type { MarketPulse } from "@hype/contracts/market-browse";
import type { MarketSummary } from "@hype/contracts/market-exchange";

import {
	dropMarketCache,
	get,
	MarketListingModel,
	oidAt,
	setupMarketFixture,
	type TestUser,
} from "./browse-fixture";

const fx = setupMarketFixture();
const WRITTEN = new Date("2026-12-09T00:42:00.000Z");
const importedIds = [oidAt(WRITTEN), oidAt(WRITTEN)];

beforeAll(async () => {
	const { beta, seller } = fx();
	const sellerId = new MarketListingModel.base.Types.ObjectId(seller.id);
	// The fields the import wrote, nothing more (no createdAt, no updatedAt).
	await MarketListingModel.collection.insertMany(
		importedIds.map((_id, n) => ({
			_id,
			itemId: beta,
			legacyId: 9000 + n,
			legacyRefs: { itemId: 70 + n, sellerId: seller.steamId },
			price: 1500 + n,
			sellerId,
			sellerSteamId: seller.steamId,
			status: "active",
		}))
	);
	dropMarketCache();
});

async function ok<T>(path: string, user?: TestUser) {
	const res = await get(path, user);
	expect(res.status).toBe(200);
	return (await res.json()) as T;
}

const imported = (listings: { createdAt: string; id: string }[]) =>
	listings.filter((l) => importedIds.some((id) => String(id) === l.id));

describe("listings without createdAt (legacy import)", () => {
	test("GET /pulse answers and dates them by the import time", async () => {
		const body = await ok<MarketPulse>("/pulse");
		expect(body.facts.forSale).toBe(8);
		// 8 active listings fit the shelf (12): the undated ones come last.
		expect(imported(body.justListed)).toHaveLength(2);
		expect(
			imported(body.justListed).every(
				(l) => l.createdAt === WRITTEN.toISOString()
			)
		).toBe(true);
	});

	test("GET /listings/item/:ref answers with them, cheapest first", async () => {
		const body = await ok<ItemListings>(`/listings/item/${fx().beta}`);
		expect(body.listings.map((l) => l.price)).toEqual([1500, 1501, 2000]);
		expect(imported(body.listings).map((l) => l.createdAt)).toEqual([
			WRITTEN.toISOString(),
			WRITTEN.toISOString(),
		]);
	});

	test("GET /items/:ref/listings answers for a signed-in viewer", async () => {
		const body = await ok<{ items: Listing[] }>(
			`/items/${fx().beta}/listings`,
			fx().viewer
		);
		expect(imported(body.items)).toHaveLength(2);
	});

	test("GET /listings/mine lists them for their seller", async () => {
		const body = await ok<{ items: Listing[] }>("/listings/mine", fx().seller);
		expect(imported(body.items).map((l) => l.createdAt)).toEqual([
			WRITTEN.toISOString(),
			WRITTEN.toISOString(),
		]);
	});

	test("GET /items/:ref is the item alone, publicly cacheable", async () => {
		const res = await get(`/items/${fx().beta}`);
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toContain("public");
		const body = (await res.json()) as MarketItemPage;
		expect(body.item.name).toBe("Beta Tag");
		expect((await get(`/items/${fx().beta}x`)).status).toBe(404);
	});
});

// Five listings of the old site have no price either (packages/db
// models/market.ts). Inserted last, so the counts above stay as they are.
describe("a legacy listing without a price", () => {
	test("GET /pulse counts it but keeps it off the shelf", async () => {
		const { beta, seller } = fx();
		const _id = oidAt(new Date("2026-12-09T00:43:00.000Z"));
		await MarketListingModel.collection.insertOne({
			_id,
			itemId: beta,
			legacyId: 9100,
			legacyRefs: { itemId: 80, sellerId: seller.steamId },
			sellerId: new MarketListingModel.base.Types.ObjectId(seller.id),
			sellerSteamId: seller.steamId,
			status: "active",
		});
		dropMarketCache();

		const body = await ok<MarketPulse>("/pulse");
		expect(body.facts.forSale).toBe(9);
		expect(body.justListed.some((l) => l.id === String(_id))).toBe(false);
		expect(imported(body.justListed)).toHaveLength(2);
		for (const l of body.justListed) {
			expect(l.forItems || Number.isFinite(l.price)).toBe(true);
		}
	});

	test("buyers do not see it, its seller does", async () => {
		const { beta, seller, viewer } = fx();
		const page = await ok<ItemListings>(`/listings/item/${beta}`);
		expect(page.listings.map((l) => l.price)).toEqual([1500, 1501, 2000]);

		const more = await ok<{ items: Listing[] }>(
			`/items/${beta}/listings`,
			viewer
		);
		expect(more.items.map((l) => l.price)).toEqual([1500, 1501, 2000]);

		// Nor is it the lowest price of the item (#5719).
		const summary = await ok<MarketSummary>(`/items/${beta}/summary`);
		expect(summary.lowestListing).toBe(1500);

		const mine = await ok<{ items: Listing[] }>("/listings/mine", seller);
		expect(mine.items.some((l) => l.price === undefined)).toBe(true);
	});
});
