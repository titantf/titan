/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	flattenPages,
	isTransient,
	keyedByOccurrence,
	mapInfiniteItems,
	mapItems,
	mapListItems,
	nextPageNumber,
	retryDelay,
	shouldRetryMutation,
	shouldRetryQuery,
} from "./cache";
import { ApiError } from "./request";

const err = (status: number, code = "X") => new ApiError(status, code, "m");

describe("retry policy", () => {
	test("transient = network, 5xx, 408/425/429", () => {
		expect(isTransient(new TypeError("Network request failed"))).toBe(true);
		expect(isTransient(err(503))).toBe(true);
		expect(isTransient(err(429))).toBe(true);
		expect(isTransient(err(400))).toBe(false);
		expect(isTransient(err(401))).toBe(false);
	});

	test("queries retry transient errors twice", () => {
		expect(shouldRetryQuery(0, err(500))).toBe(true);
		expect(shouldRetryQuery(2, err(500))).toBe(false);
		expect(shouldRetryQuery(0, err(404))).toBe(false);
	});

	test("mutations retry IN_PROGRESS but no other conflict", () => {
		expect(shouldRetryMutation(0, err(409, "IN_PROGRESS"))).toBe(true);
		expect(shouldRetryMutation(0, err(409, "IDEMPOTENCY_KEY_REUSED"))).toBe(
			false
		);
		expect(shouldRetryMutation(0, err(409, "FAVORITES_LIMIT"))).toBe(false);
		expect(shouldRetryMutation(0, new TypeError("offline"))).toBe(true);
		expect(shouldRetryMutation(2, new TypeError("offline"))).toBe(false);
		expect(shouldRetryMutation(0, err(422))).toBe(false);
	});

	test("backoff doubles and caps", () => {
		expect(retryDelay(0)).toBe(1000);
		expect(retryDelay(2)).toBe(4000);
		expect(retryDelay(10)).toBe(8000);
		// Never sooner than the server's Retry-After.
		const unknown = new ApiError(
			503,
			"OUTCOME_UNKNOWN",
			"m",
			undefined,
			undefined,
			2000
		);
		expect(retryDelay(0, unknown)).toBe(2000);
		expect(retryDelay(2, unknown)).toBe(4000);
	});

	test("a long Retry-After is not retried automatically", () => {
		const slowDown = new ApiError(
			429,
			"RATE_LIMITED",
			"m",
			undefined,
			undefined,
			60_000
		);
		expect(shouldRetryQuery(0, slowDown)).toBe(false);
		expect(shouldRetryMutation(0, slowDown)).toBe(false);
		const blip = new ApiError(
			429,
			"RATE_LIMITED",
			"m",
			undefined,
			undefined,
			1000
		);
		expect(shouldRetryQuery(0, blip)).toBe(true);
	});
});

describe("list edits", () => {
	const data = {
		pageParams: [null, "c1"],
		pages: [
			{
				items: [
					{ id: "a", n: 1 },
					{ id: "b", n: 2 },
				],
				nextCursor: "c1",
			},
			{
				items: [
					{ id: "c", n: 3 },
					{ id: "a", n: 1 },
				],
				nextCursor: null,
			},
		],
	};

	test("mapInfiniteItems maps and removes without mutating", () => {
		const next = mapInfiniteItems(data, (item) =>
			item.id === "b" ? null : { ...item, n: item.n * 10 }
		);
		expect(next?.pages[0]?.items).toEqual([{ id: "a", n: 10 }]);
		expect(next?.pages[1]?.items).toEqual([
			{ id: "c", n: 30 },
			{ id: "a", n: 10 },
		]);
		expect(data.pages.at(0)?.items).toHaveLength(2);
		const nothing: typeof data | undefined = undefined as
			| typeof data
			| undefined;
		expect(mapInfiniteItems(nothing, (x) => x)).toBeUndefined();
	});

	test("flattenPages dedupes across pages", () => {
		expect(flattenPages(data).map((i) => i.id)).toEqual(["a", "b", "c"]);
		expect(flattenPages(undefined)).toEqual([]);
	});

	test("mapItems edits a plain list", () => {
		expect(
			mapItems({ extra: 1, items: [{ id: "a" }, { id: "b" }] }, (i) =>
				i.id === "a" ? null : i
			)
		).toEqual({ extra: 1, items: [{ id: "b" }] });
	});
});

describe("keyedByOccurrence", () => {
	test("repeats get a suffix, order is kept", () => {
		expect(
			keyedByOccurrence([{ id: "a" }, { id: "b" }, { id: "a" }]).map(
				(k) => k.key
			)
		).toEqual(["a", "b", "a#2"]);
	});
});

describe("paged lists (native-inventory-truncated-200, native-forum-pagination-bypasses-query)", () => {
	test("offset pages continue until the last one", () => {
		expect(nextPageNumber({ page: 1, pages: 3 })).toEqual({ page: 2 });
		expect(nextPageNumber({ page: 3, pages: 3 })).toBeNull();
		expect(nextPageNumber({ page: 1, pages: 0 })).toBeNull();
	});

	test("rows of every loaded page are flattened once", () => {
		const data = {
			pageParams: [null, { page: 2 }],
			pages: [
				{ items: [{ id: "a" }, { id: "b" }] },
				{ items: [{ id: "b" }, { id: "c" }] },
			],
		};
		expect(flattenPages(data).map((i) => i.id)).toEqual(["a", "b", "c"]);
	});

	test("optimistic edits reach both cached shapes of a list", () => {
		const fav = (row: { favourite: boolean; id: string }) =>
			row.id === "a" ? { ...row, favourite: true } : row;
		const plain = { items: [{ favourite: false, id: "a" }], total: 1 };
		expect(mapListItems(plain, fav)).toEqual({
			items: [{ favourite: true, id: "a" }],
			total: 1,
		});
		const infinite = {
			pageParams: [null],
			pages: [{ items: [{ favourite: false, id: "a" }], page: 1, pages: 1 }],
		};
		expect(mapListItems(infinite, fav)).toEqual({
			pageParams: [null],
			pages: [{ items: [{ favourite: true, id: "a" }], page: 1, pages: 1 }],
		});
		expect(
			mapListItems<{ id: string }>(infinite, (r) => (r.id === "a" ? null : r))
		).toEqual({
			pageParams: [null],
			pages: [{ items: [], page: 1, pages: 1 }],
		});
		expect(mapListItems(undefined, fav)).toBeUndefined();
		expect(mapListItems({ other: 1 }, fav)).toEqual({ other: 1 });
	});
});
