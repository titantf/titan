/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { InfiniteData } from "@tanstack/react-query";

import {
	linkCardEdit,
	withEditedPost,
	withPostOptions,
} from "@/components/social/post-edits";
import type { FeedPage, FeedPost } from "@/components/social/types";

const post = (id: string, part: Partial<FeedPost> = {}) =>
	({ html: "old", id, likeCount: 3, message: "old", ...part }) as FeedPost;

const feed = (pages: FeedPage[]): InfiniteData<FeedPage> => ({
	pageParams: pages.map(() => null),
	pages,
});

describe("an edited post in a loaded feed (#1574)", () => {
	const edited = post("a", { html: "new", likeCount: 0, message: "new" });

	test("changes in the list and among the pinned, and keeps its likes", () => {
		const next = withEditedPost(
			feed([
				{
					items: [post("b"), post("a")],
					nextCursor: "x",
					pinned: [post("a")],
				},
				{ items: [post("c")], nextCursor: null },
			]),
			edited
		);
		const pages = next?.pages ?? [];
		expect(pages[0]?.items[1]).toMatchObject({ likeCount: 3, message: "new" });
		expect(pages[0]?.pinned?.[0]?.html).toBe("new");
		expect(pages[0]?.items[0]?.message).toBe("old");
		expect(pages[1]?.items[0]?.message).toBe("old");
		expect(pages[1]).not.toHaveProperty("pinned");
	});

	test("a feed that never loaded stays as it is", () => {
		expect(withEditedPost(undefined, edited)).toBeUndefined();
	});
});

describe("what an edit says about the link card", () => {
	const url = "https://example.com/";

	test("nothing, unless the author changed it", () => {
		expect(linkCardEdit({ off: false, url, wasOff: false })).toEqual({});
		expect(linkCardEdit({ off: true, url, wasOff: true })).toEqual({});
		expect(linkCardEdit({ off: false, url: null, wasOff: true })).toEqual({});
	});

	test("removed, and back for another link", () => {
		expect(linkCardEdit({ off: true, url, wasOff: false })).toEqual({
			linkCard: false,
		});
		expect(linkCardEdit({ off: false, url, wasOff: true })).toEqual({
			linkCard: true,
		});
	});
});

test("saved options are the post's own, and a post without a guild gets none", () => {
	const options = {
		allowReactions: true,
		approveReplies: true,
		guildOnly: null,
		replyAudience: "followers",
	} as const;
	const next = withPostOptions(post("a", { guild: null }), options);
	expect(next).toMatchObject({
		allowReactions: true,
		approveReplies: true,
		guild: null,
		message: "old",
		replyAudience: "followers",
	});
});
