/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import type { FeedComment } from "@/components/social/types";
import {
	addPosted,
	LONG_THREAD,
	latestToJump,
	parseReplySort,
	REPLY_SORT_OPTIONS,
	uniqueById,
	withoutReply,
} from "./reply-sort";

const reply = (id: string, replyTo: string | null = null) =>
	({ id, replyTo }) as FeedComment;
const ids = (items: readonly { id: string }[]) => items.map((c) => c.id);

describe("uniqueById", () => {
	test("a reply on two pages shows once, where it was first", () => {
		expect(ids(uniqueById([reply("a"), reply("b"), reply("a")]))).toEqual([
			"a",
			"b",
		]);
	});
});

describe("reply order in the address", () => {
	test("known orders are kept, anything else is oldest first", () => {
		expect(parseReplySort("newest")).toBe("newest");
		expect(parseReplySort("top")).toBe("top");
		expect(parseReplySort(undefined)).toBe("oldest");
		expect(parseReplySort("best")).toBe("oldest");
		expect(parseReplySort(["top", "newest"])).toBe("oldest");
	});

	test("the control offers Oldest, Newest and Top", () => {
		expect(REPLY_SORT_OPTIONS.map((o) => o.label)).toEqual([
			"Oldest",
			"Newest",
			"Top",
		]);
	});
});

describe("jump to latest", () => {
	const many = Array.from({ length: LONG_THREAD }, (_, i) => reply(`r${i}`));

	test("shows on long threads and on ones with more to load", () => {
		expect(latestToJump("r9", many, false)).toBe("r9");
		expect(latestToJump("far", many.slice(0, 3), true)).toBe("far");
		expect(latestToJump("r2", many.slice(0, 3), false)).toBeNull();
	});

	test("is not there when the newest is already first, or there is none", () => {
		expect(latestToJump("r0", many, true)).toBeNull();
		expect(latestToJump(null, many, true)).toBeNull();
		expect(latestToJump(undefined, many, true)).toBeNull();
	});
});

describe("replies written on this visit", () => {
	const loaded = [reply("a"), reply("b")];
	const posted = [reply("b"), reply("c"), reply("a1", "a"), reply("d")];

	test("are added once, at the end", () => {
		expect(ids(addPosted(loaded, posted, false))).toEqual([
			"a",
			"b",
			"c",
			"a1",
			"d",
		]);
	});

	test("newest first: a new top-level one is at the top", () => {
		expect(ids(addPosted(loaded, posted, true))).toEqual([
			"d",
			"c",
			"a",
			"b",
			"a1",
		]);
	});

	test("a deleted one leaves with the ones under it", () => {
		expect(ids(withoutReply(posted, "a"))).toEqual(["b", "c", "d"]);
		expect(ids(withoutReply(posted, "a1"))).toEqual(["b", "c", "d"]);
		expect(ids(withoutReply(posted, "c"))).toEqual(["b", "a1", "d"]);
	});
});
