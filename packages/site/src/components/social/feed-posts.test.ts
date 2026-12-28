import { expect, test } from "bun:test";

import {
	FIRST_PAGE,
	isShortRead,
	newestOf,
	newsTo,
	PROFILE_READ,
	postsOf,
	shownAt,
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
