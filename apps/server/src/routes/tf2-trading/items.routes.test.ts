// The Outpost's item catalog over HTTP (/api/tf2/trading/items), on the
// fixture catalog: search, the filter attributes, one item, and the catalog's
// rate limit (per account, per address signed out). Public reads, no sign-in.
import { describe, expect, test } from "bun:test";

import {
	type CatalogAttributes,
	type CatalogItem,
	catalogAttributesSchema,
	catalogItemSchema,
} from "@hype/contracts/tf2-trading/items";
import { z } from "zod";

import {
	call,
	DEFINDEX,
	expectError,
	expectLimitedPerCaller,
	expectShape,
	makeUser,
	nextIp,
	ok,
	registerOutpostSuite,
	TRADING_LIMITS,
} from "./testing/kit";

registerOutpostSuite();

const names = (items: readonly CatalogItem[]) => items.map((item) => item.name);

describe("GET /items", () => {
	test("finds items by name words, punctuation ignored, exact shape", async () => {
		const res = await call("GET", "/items?q=bills%20hat");
		const items = expectShape(
			z.array(catalogItemSchema),
			await ok<CatalogItem[]>(res)
		);
		expect(items).toHaveLength(1);
		const [hat] = items;
		expect({ ...hat, classes: [...(hat?.classes ?? [])].sort() }).toEqual({
			classes: ["heavy", "medic", "scout", "soldier"],
			defindex: DEFINDEX.billsHat,
			iconUrl: expect.any(String),
			kind: "cosmetic",
			name: "Bill's Hat",
			slot: "cosmetic",
		});
		expect(res.headers.get("cache-control")).toContain("max-age=300");
	});

	test("filters by kind, class and slot, and keeps to the limit", async () => {
		const keys = await ok<CatalogItem[]>(await call("GET", "/items?kind=key"));
		expect(names(keys)).toEqual(["Mann Co. Supply Crate Key"]);
		expect(keys[0]?.slot).toBeNull();
		expect(keys[0]?.classes).toEqual([]);

		const scout = await ok<CatalogItem[]>(
			await call("GET", "/items?class=scout&slot=primary")
		);
		expect(names(scout)).toEqual(["Scattergun"]);

		const two = await ok<CatalogItem[]>(await call("GET", "/items?limit=2"));
		expect(two).toHaveLength(2);
	});

	test("a trade good the game marks untradable is not in the catalog", async () => {
		const found = await ok<CatalogItem[]>(
			await call("GET", "/items?q=something%20special")
		);
		expect(found).toEqual([]);
	});

	test("words without a letter or digit of any item name find nothing", async () => {
		const found = await ok<CatalogItem[]>(
			await call("GET", `/items?q=${encodeURIComponent("帽子")}`)
		);
		expect(found).toEqual([]);
	});

	test("400 on a query outside the contract", async () => {
		await expectError(
			await call("GET", "/items?limit=51"),
			400,
			"VALIDATION_ERROR"
		);
		await expectError(
			await call("GET", `/items?q=${"a".repeat(61)}`),
			400,
			"VALIDATION_ERROR"
		);
		await expectError(
			await call("GET", "/items?price=5"),
			400,
			"VALIDATION_ERROR"
		);
	});

	test("429 once one caller has searched past its minute, counted per account", async () => {
		const { max } = TRADING_LIMITS.catalog;
		const ip = nextIp();
		for (let i = 0; i < max; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: the limit counts in order
			const res = await call("GET", "/items?q=hat", null, { ip });
			expect(res.status).toBe(200);
		}
		await expectError(
			await call("GET", "/items?q=hat", null, { ip }),
			429,
			"RATE_LIMITED"
		);
		// Signed in, the account counts, not the spent address.
		const user = await makeUser();
		await ok(await call("GET", "/items?q=hat", user, { ip }));
		// The single item and the attributes take from the same catalog count.
		await expectError(
			await call("GET", `/items/${DEFINDEX.scattergun}`, null, { ip }),
			429,
			"RATE_LIMITED"
		);
	});

	test("429 per account, and per address signed out", async () => {
		await expectLimitedPerCaller("catalog", (user, ip) =>
			call("GET", "/items?q=hat", user, { ip })
		);
	});
});

describe("GET /items/attributes", () => {
	test("qualities, effects, paints and killstreak tiers, exact shape", async () => {
		const res = await call("GET", "/items/attributes");
		const body = expectShape(
			catalogAttributesSchema,
			await ok<CatalogAttributes>(res)
		);
		// One entry per name, and none for an effect without a name.
		expect(body.effects).toEqual([
			{ id: 13, kind: "hat", name: "Burning Flames" },
			{ id: 38, kind: "hat", name: "Cloudy Moon" },
			{ id: 701, kind: "weapon", name: "Hot" },
			{ id: 14, kind: "hat", name: "Scorching Flames" },
			{ id: 3001, kind: "taunt", name: "Showstopper" },
		]);
		expect(body.qualities).toContainEqual({ id: 5, name: "unusual" });
		expect(body.killstreakTiers.map((tier) => tier.tier)).toEqual([1, 2, 3]);
		expect(body.paints.length).toBeGreaterThan(0);
		expect(res.headers.get("cache-control")).toContain("max-age=300");
	});

	test("the same answer signed in", async () => {
		const user = await makeUser();
		const signedOut = await ok<CatalogAttributes>(
			await call("GET", "/items/attributes")
		);
		expect(
			await ok<CatalogAttributes>(await call("GET", "/items/attributes", user))
		).toEqual(signedOut);
	});

	test("400 on any query: the attributes take none", async () => {
		for (const query of ["kind=hat", "limit=5", "q=team"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after another
			await expectError(
				await call("GET", `/items/attributes?${query}`),
				400,
				"VALIDATION_ERROR"
			);
		}
	});

	test("429 per account, and per address signed out", async () => {
		await expectLimitedPerCaller("catalog", (user, ip) =>
			call("GET", "/items/attributes", user, { ip })
		);
	});
});

describe("GET /items/:defindex", () => {
	test("one item, exact shape", async () => {
		const res = await call("GET", `/items/${DEFINDEX.scattergun}`);
		expect(expectShape(catalogItemSchema, await ok<CatalogItem>(res))).toEqual({
			classes: ["scout"],
			defindex: DEFINDEX.scattergun,
			iconUrl: expect.any(String),
			kind: "weapon",
			name: "Scattergun",
			slot: "primary",
		});
	});

	test("404 for a defindex the catalog does not have", async () => {
		await expectError(await call("GET", "/items/424242"), 404, "NOT_FOUND");
		await expectError(
			await call("GET", `/items/${DEFINDEX.somethingSpecial}`),
			404,
			"NOT_FOUND"
		);
	});

	test("400 for a path that is not a defindex, or any query", async () => {
		await expectError(
			await call("GET", "/items/scattergun"),
			400,
			"VALIDATION_ERROR"
		);
		await expectError(
			await call("GET", "/items/99999999"),
			400,
			"VALIDATION_ERROR"
		);
		await expectError(
			await call("GET", `/items/${DEFINDEX.scattergun}?quality=unique`),
			400,
			"VALIDATION_ERROR"
		);
	});

	test("429 per account, and per address signed out", async () => {
		await expectLimitedPerCaller("catalog", (user, ip) =>
			call("GET", `/items/${DEFINDEX.scattergun}`, user, { ip })
		);
	});
});
