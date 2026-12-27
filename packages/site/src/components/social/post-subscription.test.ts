import { expect, test } from "bun:test";

import { withSubscription } from "./post-edits";
import type { FeedPage, FeedPost } from "./types";

const post = (id: string) => ({ id, subscribed: false }) as FeedPost;
const page = (items: FeedPost[], pinned?: FeedPost[]): FeedPage => ({
	items,
	nextCursor: null,
	...(pinned ? { pinned } : {}),
});

test("a post's notifications are on in every place the feed has it", () => {
	const feed = {
		pageParams: [undefined, "next"],
		pages: [page([post("a")], [post("b")]), page([post("b"), post("c")])],
	};
	const after = withSubscription(feed, "b", true);
	expect(after?.pages[0]?.pinned).toEqual([{ ...post("b"), subscribed: true }]);
	expect(after?.pages[1]?.items).toEqual([
		{ ...post("b"), subscribed: true },
		post("c"),
	]);
	expect(after?.pages[0]?.items).toEqual([post("a")]);
	expect(withSubscription(undefined, "b", true)).toBeUndefined();
});
