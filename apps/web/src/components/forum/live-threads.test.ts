/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { liveArrivals, liveStart, withLiveThreads } from "./live-threads";
import type { ThreadListItem } from "./types";

const thread = (id: string, comments = 0) =>
	({ comments, id }) as ThreadListItem;

describe("withLiveThreads", () => {
	test("a thread that came in live stands on top", () => {
		const items = withLiveThreads([thread("c")], [thread("b"), thread("a")]);
		expect(items.map((t) => t.id)).toEqual(["c", "b", "a"]);
	});

	test("once the feed has it, the feed's newer copy shows, once", () => {
		const items = withLiveThreads(
			[thread("c", 0)],
			[thread("pinned"), thread("c", 4), thread("a")]
		);
		expect(items.map((t) => [t.id, t.comments])).toEqual([
			["pinned", 0],
			["c", 4],
			["a", 0],
		]);
	});
});

describe("liveStart", () => {
	test("the newest loaded thread, wherever it stands", () => {
		expect(liveStart([thread("a"), thread("c"), thread("b")])).toBe("c");
	});

	test("an empty feed starts before every thread", () => {
		expect(liveStart([])).toBe("000000000000000000000000");
	});
});

describe("liveArrivals", () => {
	const at = (id: string, createdAt: string, lastActivityAt: string) =>
		({ createdAt, id, lastActivityAt }) as ThreadListItem;
	// Old threads with replies of today, as Recent Activity shows them first.
	const loaded = [
		at("b", "2026-01-02", "2026-05-09"),
		at("a", "2026-01-01", "2026-05-08"),
	];
	const quiet = at("c", "2026-03-01", "2026-03-01");
	const made = at("d", "2026-05-10", "2026-05-10");
	const idsOf = (items: ThreadListItem[]) => items.map((t) => t.id);

	test("a quieter thread of a next page does not come in on top", () => {
		const arrivals = liveArrivals([made, quiet], loaded, {
			feed: "recent",
			hasMore: true,
		});
		expect(idsOf(arrivals)).toEqual(["d"]);
	});

	test("with the whole feed loaded, or none, every other thread is new", () => {
		const whole = { feed: "recent", hasMore: false } as const;
		expect(idsOf(liveArrivals([made, quiet], loaded, whole))).toEqual([
			"d",
			"c",
		]);
		expect(idsOf(liveArrivals([made], [], whole))).toEqual(["d"]);
		expect(liveArrivals(loaded, loaded, whole)).toEqual([]);
	});

	test("What's New goes by the time a thread was made", () => {
		const arrivals = liveArrivals([made, quiet], loaded, {
			feed: "new",
			hasMore: true,
		});
		expect(idsOf(arrivals)).toEqual(["d", "c"]);
	});
});
