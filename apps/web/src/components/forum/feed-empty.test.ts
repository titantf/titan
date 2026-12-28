/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { THREAD_FEEDS } from "@hype/contracts/forum";

import { FEED_EMPTY_TEXT } from "./feed-empty";

const FIRST_THREAD = "Be the first to start a discussion.";

describe("the line of an empty feed", () => {
	test("only the feeds a new thread lands in ask for one", () => {
		const asking = THREAD_FEEDS.filter(
			(feed) => FEED_EMPTY_TEXT[feed] === FIRST_THREAD
		);
		expect(asking).toEqual(["new", "recent"]);
	});

	test("every other feed says something of its own", () => {
		const own = THREAD_FEEDS.map((feed) => FEED_EMPTY_TEXT[feed]).filter(
			(text) => text !== FIRST_THREAD
		);
		expect(own).toHaveLength(THREAD_FEEDS.length - 2);
		expect(new Set(own).size).toBe(own.length);
	});
});
