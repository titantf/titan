// HTTP-level checks of /api/market/listings: the required Idempotency-Key,
// idempotent replay and concurrency of the listing buy (spend path), the
// replayed create, the standard error shape, the cached overview and its
// index, and cursor pagination.
import { describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
	InventoryItemModel,
	LedgerEntryModel,
	MarketListingModel,
} from "@hype/db";

import { giveItem } from "../../services/market/market.fixtures";
import { errorCode } from "../../testing/test-client";
import {
	credits,
	loadMarketRoutesSuite,
	makeRouteItem,
	ownerOf,
} from "./market-routes.fixtures";

const { call, makeListing, makeUser } = await loadMarketRoutesSuite();

describe("market mutations require an Idempotency-Key", () => {
	test("missing key → 400 before any work", async () => {
		const buyer = await makeUser({ credits: 10_000 });
		const seller = await makeUser();
		const { id } = await makeListing(seller);
		const res = await call("POST", `/listings/${id}/buy`, {
			key: null,
			user: buyer,
		});
		expect(res.status).toBe(400);
		expect(await errorCode(res)).toBe("IDEMPOTENCY_KEY_REQUIRED");
		expect((await MarketListingModel.findById(id).lean())?.status).toBe(
			"active"
		);
	});
});

describe("listing buy (spend path)", () => {
	test("exact retry replays the stored response; seller paid once", async () => {
		const seller = await makeUser();
		const buyer = await makeUser({ credits: 10_000 });
		const { id } = await makeListing(seller, 700);
		const key = randomUUID();
		const first = await call("POST", `/listings/${id}/buy`, {
			key,
			user: buyer,
		});
		expect(first.status).toBe(200);
		const firstBody = await first.json();
		const replay = await call("POST", `/listings/${id}/buy`, {
			key,
			user: buyer,
		});
		expect(replay.status).toBe(200);
		expect(replay.headers.get("idempotent-replayed")).toBe("true");
		expect(await replay.json()).toEqual(firstBody);
		expect(await credits(buyer)).toBe(10_000 - 700);
		expect(await credits(seller)).toBe(700);
		expect(
			await LedgerEntryModel.countDocuments({
				reason: "market.listing.buy",
				userId: buyer.id,
			})
		).toBe(1);
		expect(await InventoryItemModel.countDocuments({ userId: buyer.id })).toBe(
			1
		);
	});

	test("concurrent buyers: exactly one wins, the rest get 409 SOLD", async () => {
		const seller = await makeUser();
		const { id } = await makeListing(seller, 300);
		const buyers = await Promise.all(
			[0, 1, 2, 3, 4].map(() => makeUser({ credits: 1000 }))
		);
		const results = await Promise.all(
			buyers.map((b) => call("POST", `/listings/${id}/buy`, { user: b }))
		);
		const statuses = results.map((r) => r.status).sort();
		expect(statuses).toEqual([200, 409, 409, 409, 409]);
		for (const r of results.filter((x) => x.status === 409)) {
			// biome-ignore lint/performance/noAwaitInLoops: reading a few response bodies
			expect(await errorCode(r)).toBe("SOLD");
		}
		expect(await credits(seller)).toBe(300);
	});

	test("concurrent duplicates of one key run the purchase once", async () => {
		const seller = await makeUser();
		const buyer = await makeUser({ credits: 5000 });
		const { id } = await makeListing(seller, 400);
		const key = randomUUID();
		const results = await Promise.all(
			[0, 1, 2].map(() =>
				call("POST", `/listings/${id}/buy`, { key, user: buyer })
			)
		);
		for (const r of results) {
			expect([200, 409]).toContain(r.status);
			if (r.status === 409) {
				// biome-ignore lint/performance/noAwaitInLoops: reading a few response bodies
				expect(await errorCode(r)).toBe("IN_PROGRESS");
			}
		}
		expect(results.some((r) => r.status === 200)).toBe(true);
		expect(await credits(buyer)).toBe(5000 - 400);
		expect(await credits(seller)).toBe(400);
	});

	test("own listing → top-level domain code, nothing charged", async () => {
		const seller = await makeUser({ credits: 1000 });
		const { id } = await makeListing(seller, 100);
		const res = await call("POST", `/listings/${id}/buy`, { user: seller });
		expect(res.status).toBe(409);
		expect(await errorCode(res)).toBe("OWN_LISTING");
		expect(await credits(seller)).toBe(1000);
		expect((await MarketListingModel.findById(id).lean())?.status).toBe(
			"active"
		);
	});
});

describe("listing create", () => {
	test("replayed create lists the item once", async () => {
		const seller = await makeUser();
		const item = await makeRouteItem();
		const inv = await giveItem(ownerOf(seller), item._id);
		const key = randomUUID();
		const body = { inventoryItemId: String(inv._id), price: "5.00" };
		const first = await call("POST", "/listings", { body, key, user: seller });
		const second = await call("POST", "/listings", { body, key, user: seller });
		expect(first.status).toBe(201);
		expect(second.status).toBe(201);
		expect(second.headers.get("idempotent-replayed")).toBe("true");
		expect(
			await MarketListingModel.countDocuments({ sellerId: seller.id })
		).toBe(1);
	});

	test("invalid dollar amount → 400 INVALID_AMOUNT", async () => {
		const seller = await makeUser();
		const item = await makeRouteItem();
		const inv = await giveItem({ userId: seller.id }, item._id);
		const res = await call("POST", "/listings", {
			body: { inventoryItemId: String(inv._id), price: "abc" },
			user: seller,
		});
		expect(res.status).toBe(400);
		expect(await errorCode(res)).toBe("INVALID_AMOUNT");
	});
});

describe("reads", () => {
	test("overview is publicly cacheable and served from the status index", async () => {
		const res = await call("GET", "/listings");
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toContain("public");
		const explain = (await MarketListingModel.aggregate([
			{ $match: { status: "active" } },
			{ $group: { _id: "$itemId", minPrice: { $min: "$price" } } },
		]).explain("queryPlanner")) as unknown;
		const plan = JSON.stringify(explain);
		expect(plan).not.toContain("COLLSCAN");
		expect(plan).toContain("status_1_itemId_1_price_1");
	});

	test("item listings paginate with a cursor, cheapest first", async () => {
		const seller = await makeUser();
		const item = await makeRouteItem(0);
		const invs = await InventoryItemModel.insertMany(
			[300, 100, 200].map(() => ({ itemId: item._id, userId: seller.id }))
		);
		for (const [i, price] of [3, 1, 2].entries()) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential setup
			const res = await call("POST", "/listings", {
				body: { inventoryItemId: String(invs[i]?._id), price },
				user: seller,
			});
			expect(res.status).toBe(201);
		}
		const prices: number[] = [];
		let cursor: string | null = null;
		do {
			const qs: string = cursor
				? `?limit=2&cursor=${encodeURIComponent(cursor)}`
				: "?limit=2";
			// biome-ignore lint/performance/noAwaitInLoops: walking pages
			const res = await call("GET", `/listings/item/${item._id}${qs}`);
			const page = (await res.json()) as {
				listings: { price: number }[];
				nextCursor: string | null;
			};
			prices.push(...page.listings.map((l) => l.price));
			cursor = page.nextCursor;
		} while (cursor);
		expect(prices).toEqual([100, 200, 300]);
	});
});
