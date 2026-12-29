import { expect, test } from "bun:test";
import { type InfiniteData, QueryClient } from "@tanstack/react-query";

import {
	dropPost,
	FIRST_PAGE,
	isShortRead,
	newestOf,
	newsTo,
	PROFILE_READ,
	postsOf,
	shownAt,
	withNews,
	withPosted,
} from "./feed-posts";
import type { FeedPage, FeedPost } from "./types";

const post = (id: string, by?: string) =>
	({
		createdAt: "2026-12-01T10:00:00.000Z",
		id,
		...(by
			? { repost: { at: "2026-12-03T10:00:00.000Z", by: { id: by }, id: "r" } }
			: {}),
	}) as FeedPost;

const page = (items: FeedPost[]): FeedPage => ({ items, nextCursor: null });
const ids = (posts: FeedPost[]) => posts.map(({ id }) => id);

test("a post in two pages keeps its first place, a pinned one is on top only", () => {
	const data = {
		pageParams: [undefined, "next"],
		pages: [
			page([post("a", "ana"), post("p"), post("b")]),
			page([post("c"), post("a"), post("b", "bo")]),
		],
	};
	const posts = postsOf(data, [post("p")]);
	expect(ids(posts)).toEqual(["a", "b", "c"]);
	expect(posts[0]?.repost?.by.id).toBe("ana");
	expect(postsOf(undefined, [])).toEqual([]);
});

test("a deleted post leaves every loaded feed, not only the open tab", () => {
	const client = new QueryClient();
	const recent = ["social", "feed", "all", "all", ""];
	const trending = ["social", "feed", "all", "trending", ""];
	const asked = ["social", "fresh", "all", "all", "", "a"];
	client.setQueryData(recent, {
		pageParams: [undefined],
		pages: [{ ...page([post("a"), post("b")]), pinned: [post("p")] }],
	});
	client.setQueryData(trending, {
		pageParams: [undefined, "next"],
		pages: [page([post("b")]), page([post("c"), post("p")])],
	});
	client.setQueryData(asked, page([post("b")]));
	dropPost(client, "b");
	dropPost(client, "p");
	const shown = (key: string[]) =>
		client.getQueryData<InfiniteData<FeedPage>>(key)?.pages ?? [];
	expect(shown(recent).map((p) => ids(p.items))).toEqual([["a"]]);
	expect(shown(recent)[0]?.pinned).toEqual([]);
	expect(shown(trending).map((p) => ids(p.items))).toEqual([[], ["c"]]);
	expect(client.getQueryData<FeedPage>(asked)?.items).toHaveLength(1);
});

test("a reposted post stands at its repost, and polling goes on from there", () => {
	expect(shownAt(post("a"))).toBe("2026-12-01T10:00:00.000Z");
	expect(shownAt(post("a", "ana"))).toBe("2026-12-03T10:00:00.000Z");
	expect(newestOf(page([post("a", "ana")]))).toBe("r");
	expect(newestOf(page([post("a")]))).toBe("a");
	expect(newestOf(page([]))).toBeUndefined();
	expect(newestOf(undefined)).toBeUndefined();
});

test("a profile's short read is one page of at most its size", () => {
	const read = (...sizes: number[]) => ({
		pageParams: sizes.map(() => undefined),
		pages: sizes.map((size) =>
			page(Array.from({ length: size }, (_, i) => post(`${size}-${i}`)))
		),
	});
	expect(isShortRead(read(PROFILE_READ))).toBe(true);
	expect(isShortRead(read(FIRST_PAGE))).toBe(false);
	expect(isShortRead(read(PROFILE_READ, FIRST_PAGE - PROFILE_READ))).toBe(
		false
	);
	expect(isShortRead(undefined)).toBe(false);
});

test("your own repost is no news to you", () => {
	const fresh = [post("a", "me"), post("b", "ana"), post("c")];
	expect(ids(newsTo("me", fresh))).toEqual(["b", "c"]);
	expect(ids(newsTo(undefined, fresh))).toEqual(["a", "b", "c"]);
	expect(newsTo("me", undefined)).toEqual([]);
});

test("your own new post does not hide what others posted before it", () => {
	const list = withPosted(page([post("a"), post("b")]), post("mine"));
	expect(ids(list.items)).toEqual(["mine", "a", "b"]);
	// Still asked for after "a", where "early" is newer and "mine" is too.
	expect(newestOf(list)).toBe("a");
	const fresh = page([post("late"), post("mine"), post("early")]);
	const news = newsTo("me", fresh.items, list.posted);
	expect(ids(news)).toEqual(["late", "early"]);

	const shown = withNews(list, fresh, news);
	expect(ids(shown.items)).toEqual(["late", "early", "mine", "a", "b"]);
	expect(newestOf(shown)).toBe("late");
	// A second one of your own: still after what was read.
	expect(newestOf(withPosted(shown, post("again")))).toBe("late");
	// Somebody else's repost of it is news.
	expect(ids(newsTo("me", [post("mine", "ana")], list.posted))).toEqual([
		"mine",
	]);
	// In a list without a post there is nothing to go on from but your own.
	expect(newestOf(withPosted(page([]), post("mine")))).toBe("mine");
});
