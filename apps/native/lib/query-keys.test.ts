/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { matchQuery, QueryClient } from "@tanstack/react-query";

import { apiKey, infiniteKey, keys, normalizeQuery, paths } from "./query-keys";

describe("normalizeQuery", () => {
	test("drops empty values and sorts keys", () => {
		expect(
			normalizeQuery({ b: 2, a: "x", c: undefined, d: null, e: "", f: false })
		).toEqual({ a: "x", b: 2, f: false });
		expect(Object.keys(normalizeQuery({ z: 1, a: 1 }) ?? {})).toEqual([
			"a",
			"z",
		]);
		expect(normalizeQuery({ a: undefined })).toBeNull();
		expect(normalizeQuery()).toBeNull();
	});
});

describe("apiKey", () => {
	test("is stable regardless of query order", () => {
		expect(apiKey("/api/x", { a: 1, b: 2 })).toEqual(
			apiKey("/api/x", { b: 2, a: 1 })
		);
		expect(apiKey("/api/x", {})).toEqual(["api", "/api/x"]);
	});

	test("the bare path key is a prefix of every variant (invalidation)", () => {
		const client = new QueryClient();
		const cache = client.getQueryCache();
		const received = cache.build(client, { queryKey: keys.trades("received") });
		const sent = cache.build(client, { queryKey: keys.trades("sent") });
		const other = cache.build(client, { queryKey: keys.inventory() });
		const filter = { queryKey: keys.tradesAll() };
		expect(matchQuery(filter, received)).toBe(true);
		expect(matchQuery(filter, sent)).toBe(true);
		expect(matchQuery(filter, other)).toBe(false);
	});

	test("a buy reaches the loaded pages of an item's sellers", () => {
		const client = new QueryClient();
		const pages = client.getQueryCache().build(client, {
			queryKey: infiniteKey(paths.itemSellers("7"), { limit: 50 }),
		});
		expect(paths.itemSellers("7")).toBe("/api/market/items/7/listings");
		expect(matchQuery({ queryKey: keys.itemSellers("7") }, pages)).toBe(true);
		expect(matchQuery({ queryKey: keys.itemSellers("8") }, pages)).toBe(false);
	});

	test("infinite keys never collide with plain ones", () => {
		expect(infiniteKey("/api/x")).not.toEqual(apiKey("/api/x"));
		expect(keys.notifications().at(-1)).toBe("infinite");
	});
});

describe("paths", () => {
	test("encode ids and tokens", () => {
		expect(paths.pushToken("ExponentPushToken[abc]")).toBe(
			"/api/core/push-tokens/ExponentPushToken%5Babc%5D"
		);
		expect(paths.tradeAction("a/b", "accept")).toBe(
			"/api/market/trades/a%2Fb/accept"
		);
		expect(paths.loadoutSlot(0, 3)).toBe("/api/inventory/loadout/0/3");
	});
});
