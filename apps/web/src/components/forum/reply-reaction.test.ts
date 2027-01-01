/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { withReaction } from "@hype/contracts/reaction-state";
import type { CommentsData } from "./comments-query";
import { changeReply, changeReplyPages } from "./reply-reaction";
import type { CommentItem, ReactionGroup } from "./types";

const emote = { id: "smile", image: "", mine: false, name: "smile" };
const byAna: ReactionGroup = {
	count: 1,
	emote,
	mine: false,
	reactors: ["Ana"],
};

const reply = (id: string, extra: Partial<CommentItem> = {}): CommentItem => ({
	author: {
		avatar: "",
		badge: null,
		id: `u-${id}`,
		name: id,
		nameColor: "",
		posts: 0,
		steamId: "",
	},
	canDelete: false,
	createdAt: "2026-12-21T00:00:00.000Z",
	html: id,
	id,
	legacyId: null,
	liked: false,
	likes: 0,
	parentId: null,
	reactions: [],
	replies: [],
	...extra,
});

const page = (...items: CommentItem[]): CommentsData => ({
	items,
	total: items.length,
});

const react = (reactions: ReactionGroup[]) =>
	withReaction(reactions, { emote, reacted: true });

describe("a reaction on a reply (#1235)", () => {
	test("shows on a top-level reply, and leaves the others alone", () => {
		const data = page(reply("a", { reactions: [byAna] }), reply("b"));
		const { items } = changeReply(data, "a", react);
		expect(items[0]?.reactions).toEqual([{ ...byAna, count: 2, mine: true }]);
		expect(items[1]).toBe(data.items[1] as CommentItem);
	});

	test("shows on a reply under another one", () => {
		const under = reply("c", { parentId: "a" });
		const data = page(reply("a", { replies: [under] }), reply("b"));
		const [top] = changeReply(data, "c", react).items;
		expect(top?.reactions).toEqual([]);
		const [group] = top?.replies[0]?.reactions ?? [];
		expect(group).toMatchObject({ count: 1, mine: true });
	});

	test("shows on a reply an older server sent without reactions", () => {
		const data = page(reply("a", { reactions: undefined }));
		const { items } = changeReply(data, "a", react);
		expect(items[0]?.reactions).toHaveLength(1);
	});

	test("finds the reply on any loaded page", () => {
		const data = {
			pageParams: [undefined, "next"],
			pages: [page(reply("a")), page(reply("b"))],
		};
		const changed = changeReplyPages(data, "b", react);
		expect(changed.pageParams).toEqual(data.pageParams);
		const [first, second] = changed.pages;
		expect(first?.items[0]?.reactions).toEqual([]);
		expect(second?.items[0]?.reactions).toHaveLength(1);
	});
});
