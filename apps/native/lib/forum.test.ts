/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { ForumComment } from "@hype/contracts/forum";

import {
	FORUM_MAX_TAGS,
	forumRows,
	pinnedFirst,
	rewardMessage,
	threadDraftError,
	toggleTag,
} from "./forum";

const comment = (
	id: string,
	inReplyTo: string | null = null,
	replies: ForumComment[] = []
): ForumComment => ({
	author: {
		avatar: "",
		badge: null,
		id: "u1",
		name: "Pyro",
		nameColor: "",
		posts: 1,
		steamId: "76561198000000000",
	},
	canDelete: true,
	createdAt: "2026-12-21T10:00:00.000Z",
	html: "<p>hi</p>",
	id,
	inReplyTo,
	legacyId: null,
	liked: false,
	likes: 0,
	parentId: null,
	replies,
});

const shape = (items: ForumComment[]) =>
	forumRows(items).map((row) => `${row.depth}:${row.id}`);

test("pinned threads are on top and not repeated below", () => {
	const [a, b, c] = [{ id: "a" }, { id: "b" }, { id: "c" }];
	expect(pinnedFirst([c], [a, b, c])).toEqual([c, a, b]);
	expect(pinnedFirst(undefined, [a, b])).toEqual([a, b]);
	expect(pinnedFirst([c], [])).toEqual([]);
});

describe("rewardMessage", () => {
	test("names the action, nothing on cooldown", () => {
		expect(rewardMessage({ gems: 2, kind: "forumComment" })).toBe(
			"You have collected 2 gems for commenting on a forum thread."
		);
		expect(rewardMessage({ gems: 5, kind: "forumThread" })).toContain(
			"creating a forum thread"
		);
		expect(rewardMessage({ gems: 0, kind: "forumThread" })).toBeNull();
		expect(rewardMessage(null)).toBeNull();
	});
});

describe("threadDraftError", () => {
	test("needs a title, then content", () => {
		expect(threadDraftError({ message: "body", title: "  " })).toBe(
			"Enter a title."
		);
		expect(threadDraftError({ message: "\n", title: "Hi" })).toBe(
			"Write the thread content."
		);
		expect(threadDraftError({ message: "body", title: "Hi" })).toBeNull();
	});
});

describe("toggleTag", () => {
	test("adds and removes", () => {
		expect(toggleTag([], "a")).toEqual(["a"]);
		expect(toggleTag(["a", "b"], "a")).toEqual(["b"]);
	});

	test(`never more than ${FORUM_MAX_TAGS}`, () => {
		expect(toggleTag(["a", "b", "c"], "d")).toEqual(["a", "b", "c"]);
		expect(toggleTag(["a", "b", "c"], "c")).toEqual(["a", "b"]);
	});
});

describe("forumRows", () => {
	test("each reply sits under the one it answers", () => {
		const items = [
			comment("a", null, [
				comment("a1"),
				comment("a2"),
				comment("a1x", "a1"),
				comment("a1y", "a1x"),
			]),
			comment("b"),
		];
		expect(shape(items)).toEqual([
			"0:a",
			"1:a1",
			"2:a1x",
			"3:a1y",
			"1:a2",
			"0:b",
		]);
	});

	test("a reply to one that is gone stays, under the top-level comment", () => {
		expect(shape([comment("a", null, [comment("a9", "gone")])])).toEqual([
			"0:a",
			"1:a9",
		]);
		expect(shape([comment("a", null, [comment("a1", "a1")])])).toEqual([
			"0:a",
			"1:a1",
		]);
	});
});
