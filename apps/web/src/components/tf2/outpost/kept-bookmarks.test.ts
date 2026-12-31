/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { ApiError } from "@/lib/api-client";
import {
	type BookmarkRead,
	failedTitle,
	type Kept,
	keptBookmarks,
} from "./kept-bookmarks";
import { SAMPLE_TRADES } from "./outpost-sample";

const [listing] = SAMPLE_TRADES;
const read = (change: Partial<BookmarkRead>): BookmarkRead => ({
	error: null,
	errorUpdateCount: 0,
	isPending: false,
	...change,
});
const failure = (status: number) =>
	read({
		error: new ApiError(status, "CODE", "No"),
		errorUpdateCount: 1,
	});

describe("bookmarks kept in the browser", () => {
	test("only a trade the board does not have is gone", () => {
		const { failed, rows } = keptBookmarks(
			["a", "b", "c"],
			[read({ data: listing }), failure(404), failure(503)]
		);
		expect(rows).toEqual([
			{ id: "a", listing },
			{ id: "b", listing: null },
		] as Kept[]);
		expect(failed).toEqual(["c"]);
	});

	test("the first load waits for all, another try keeps what is there", () => {
		const loaded = read({ data: listing });
		const first = read({ isPending: true });
		expect(keptBookmarks(["a", "b"], [loaded, first]).rows).toBeNull();
		const again = read({ errorUpdateCount: 1, isPending: true });
		expect(keptBookmarks(["a", "b"], [loaded, again])).toEqual({
			failed: ["b"],
			rows: [{ id: "a", listing: listing ?? null }],
		});
	});

	test("says how many are missing", () => {
		expect(failedTitle(3, 3)).toBe("Couldn't load your bookmarks");
		expect(failedTitle(1, 3)).toBe("Couldn't load 1 bookmark");
		expect(failedTitle(2, 3)).toBe("Couldn't load 2 bookmarks");
	});
});
