// HTTP-level checks of GET /api/market/browse, the Marketplace grid: role
// none, validation, every filter and sort, "I can afford", "I can trade for
// it", paging and the numbers of a card. The route only reads: the market it
// looks at is ./browse-fixture.ts.
import { describe, expect, test } from "bun:test";
import type { BrowsePage } from "@hype/contracts/market-browse";
import type { ErrorBody } from "./browse-fixture";
import {
	browse,
	get,
	MINUTE,
	names,
	now,
	oid,
	setupMarketFixture,
} from "./browse-fixture";

const fx = setupMarketFixture();

describe("GET /browse without a session", () => {
	test("lists every item with an active listing, newest listing first, publicly cacheable", async () => {
		const res = await get("/browse");
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toContain("public");
		const page = (await res.json()) as BrowsePage;
		expect(page.total).toBe(4);
		expect(page.page).toBe(1);
		expect(page.pages).toBe(1);
		expect(names(page)).toEqual([
			"Delta Trail",
			"Alpha Trail",
			"Gamma Dye",
			"Beta Tag",
		]);
	});

	test("a card carries counts, the lowest credit price and the sales numbers", async () => {
		const page = await browse("sort=name");
		const [alpha, beta, delta, gamma] = page.items;
		expect(alpha).toMatchObject({
			count: 2,
			forItemsCount: 0,
			median24h: 500,
			minPrice: 300,
			topOrder: null,
			volume24h: 2,
		});
		// A day three days ago (300) and the days of the two recent sales.
		expect(alpha?.spark.length).toBeGreaterThanOrEqual(2);
		expect(alpha?.spark[0]).toBe(300);
		expect(alpha?.listedAt).toBe(new Date(now - 10 * MINUTE).toISOString());
		// The expired 1800 order does not count; the sale two days ago draws
		// one point and is not "today".
		expect(beta).toMatchObject({
			count: 1,
			median24h: null,
			minPrice: 2000,
			topOrder: 1500,
			volume24h: 0,
		});
		expect(beta?.spark).toEqual([1900]);
		expect(delta).toMatchObject({ count: 2, forItemsCount: 1, minPrice: 100 });
		// Every Gamma listing asks for items: no credit price, and the item
		// trade (price 0) is not a sale price.
		expect(gamma).toMatchObject({
			count: 1,
			forItemsCount: 1,
			median24h: null,
			minPrice: null,
			spark: [],
			volume24h: 0,
		});
		const dto = alpha as unknown as Record<string, unknown>;
		expect(dto._id).toBeUndefined();
		expect(typeof alpha?.item.id).toBe("string");
	});

	test("facets list the types and qualities on the market, whatever the filter", async () => {
		const page = await browse("type=Trail&q=alpha");
		expect(page.facets.types).toEqual([
			{ count: 1, value: "Chat Dye" },
			{ count: 1, value: "Name Tag" },
			{ count: 2, value: "Trail" },
		]);
		expect(page.facets.qualities).toEqual([
			{ count: 1, value: "Common" },
			{ count: 2, value: "Rare" },
			{ count: 1, value: "Epic" },
		]);
	});
});

describe("GET /browse validation", () => {
	const bad = [
		"sort=cheapest",
		"mode=gems",
		"minPrice=-1",
		"maxPrice=1.5",
		"minPrice=500&maxPrice=100",
		"maxPrice=100000001",
		"afford=yes",
		"tradable=true",
		"limit=0",
		"limit=61",
		"page=0",
		"page=10001",
		`q=${"x".repeat(61)}`,
		`type=${"x".repeat(49)}`,
		"items=not-an-id",
		`items=${"a".repeat(24)},`,
		`items=${Array.from({ length: 61 }, () => "a".repeat(24)).join(",")}`,
	];
	for (const [n, query] of bad.entries()) {
		test(`#${n + 1} ?${query.slice(0, 40)} is a 400 VALIDATION_ERROR`, async () => {
			const res = await get(`/browse?${query}`);
			expect(res.status).toBe(400);
			expect(((await res.json()) as ErrorBody).error.code).toBe(
				"VALIDATION_ERROR"
			);
		});
	}

	for (const query of ["afford=1", "tradable=1", "afford=1&tradable=1"]) {
		test(`?${query} without a session is a 401`, async () => {
			const res = await get(`/browse?${query}`);
			expect(res.status).toBe(401);
			expect(((await res.json()) as ErrorBody).error.code).toBe("UNAUTHORIZED");
		});
	}

	test("switched off, the personal filters are no filter at all", async () => {
		expect((await browse("afford=0&tradable=0")).total).toBe(4);
	});
});

describe("GET /browse filters", () => {
	test("search matches quality and name, any case", async () => {
		expect(names(await browse("q=TRAIL&sort=name"))).toEqual([
			"Alpha Trail",
			"Delta Trail",
		]);
		expect(names(await browse("q=rare%20alpha"))).toEqual(["Alpha Trail"]);
		expect((await browse("q=nothing-like-this")).total).toBe(0);
	});

	test("type and quality", async () => {
		expect(names(await browse("type=Trail&sort=name"))).toEqual([
			"Alpha Trail",
			"Delta Trail",
		]);
		expect(names(await browse("quality=rare&sort=name"))).toEqual([
			"Alpha Trail",
			"Gamma Dye",
		]);
		expect(names(await browse("type=Trail&quality=Common"))).toEqual([
			"Delta Trail",
		]);
	});

	test("the price range looks at the lowest credit price", async () => {
		// Alpha has a 500 listing too, but its lowest is 300.
		expect(names(await browse("minPrice=200&maxPrice=1000"))).toEqual([
			"Alpha Trail",
		]);
		expect(names(await browse("minPrice=400&maxPrice=1000"))).toEqual([]);
		// No credit price (Gamma) never matches a price filter.
		expect(names(await browse("minPrice=0&sort=name"))).toEqual([
			"Alpha Trail",
			"Beta Tag",
			"Delta Trail",
		]);
		expect(names(await browse("maxPrice=100"))).toEqual(["Delta Trail"]);
	});

	test("items: the market numbers of a known set of items", async () => {
		const page = await browse(
			`items=${String(fx().gamma)},${String(fx().alpha)}&sort=name`
		);
		expect(names(page)).toEqual(["Alpha Trail", "Gamma Dye"]);
		expect(page.items[0]?.minPrice).toBe(300);
		// An item with no active listing is simply not in the answer.
		expect((await browse(`items=${String(oid())}`)).total).toBe(0);
	});

	test("for credits, for items", async () => {
		expect(names(await browse("mode=credits&sort=name"))).toEqual([
			"Alpha Trail",
			"Beta Tag",
			"Delta Trail",
		]);
		expect(names(await browse("mode=items&sort=name"))).toEqual([
			"Delta Trail",
			"Gamma Dye",
		]);
	});
});

describe("GET /browse sorts", () => {
	test("price low to high and high to low keep items without a credit price last", async () => {
		expect(names(await browse("sort=price_asc"))).toEqual([
			"Delta Trail",
			"Alpha Trail",
			"Beta Tag",
			"Gamma Dye",
		]);
		expect(names(await browse("sort=price_desc"))).toEqual([
			"Beta Tag",
			"Alpha Trail",
			"Delta Trail",
			"Gamma Dye",
		]);
	});

	test("most for sale (name breaks ties) and name", async () => {
		expect(names(await browse("sort=count"))).toEqual([
			"Alpha Trail",
			"Delta Trail",
			"Beta Tag",
			"Gamma Dye",
		]);
		expect(names(await browse("sort=name"))).toEqual([
			"Alpha Trail",
			"Beta Tag",
			"Delta Trail",
			"Gamma Dye",
		]);
	});
});

describe("GET /browse personal filters", () => {
	test("I can afford: the caller's credits against the lowest price, never cached publicly", async () => {
		const res = await get("/browse?afford=1&sort=name", fx().viewer);
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control") ?? "").not.toContain("public");
		// 400 credits: Alpha (300) and Delta (100), not Beta (2000), not Gamma.
		expect(names((await res.json()) as BrowsePage)).toEqual([
			"Alpha Trail",
			"Delta Trail",
		]);
		expect((await browse("afford=1", fx().poor)).total).toBe(0);
	});

	test("the balance is read on the server, not taken from the request", async () => {
		const page = await browse("afford=1&maxPrice=100000000", fx().viewer);
		expect(names(page)).not.toContain("Beta Tag");
	});

	test("I can trade for it: a listing whose wanted items the caller owns", async () => {
		// The viewer owns one Alpha: Gamma asks for exactly that. Delta's
		// listing asks for two Beta, which the viewer does not own.
		expect(names(await browse("tradable=1", fx().viewer))).toEqual([
			"Gamma Dye",
		]);
		expect((await browse("tradable=1", fx().poor)).total).toBe(0);
		// The seller owns an Alpha too, but the Gamma listing is their own.
		expect((await browse("tradable=1", fx().seller)).total).toBe(0);
	});

	test("personal filters combine with the others", async () => {
		expect(
			names(await browse("afford=1&type=Trail&maxPrice=200", fx().viewer))
		).toEqual(["Delta Trail"]);
		expect((await browse("tradable=1&mode=credits", fx().viewer)).total).toBe(
			0
		);
	});
});

describe("GET /browse paging", () => {
	test("pages do not overlap and the totals stay the same", async () => {
		const first = await browse("sort=name&limit=3");
		const second = await browse("sort=name&limit=3&page=2");
		expect(first).toMatchObject({ limit: 3, page: 1, pages: 2, total: 4 });
		expect(second).toMatchObject({ limit: 3, page: 2, pages: 2, total: 4 });
		expect(names(first)).toEqual(["Alpha Trail", "Beta Tag", "Delta Trail"]);
		expect(names(second)).toEqual(["Gamma Dye"]);
	});

	test("a page past the end is empty, not an error", async () => {
		const page = await browse("limit=3&page=9");
		expect(page.items).toEqual([]);
		expect(page.total).toBe(4);
	});
});
