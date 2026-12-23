/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { flatReplies, replyView } from "./reply-view";
import type { CommentItem } from "./types";

const comment = (
	id: string,
	parentId: string | null = null,
	inReplyTo: string | null = null,
	replies: CommentItem[] = []
): CommentItem => ({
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
	inReplyTo,
	legacyId: null,
	liked: false,
	likes: 0,
	parentId,
	replies,
});

/** t1 <- a <- b <- c <- d <- e, with a second answer to a and to t1. */
const THREAD = [
	comment("t1", null, null, [
		comment("a", "t1"),
		comment("b", "t1", "a"),
		comment("c", "t1", "b"),
		comment("other", "t1"),
		comment("d", "t1", "c"),
		comment("a2", "t1", "a"),
		comment("e", "t1", "d"),
	]),
	comment("t2", null, null, [comment("z", "t2")]),
];

const ids = (rows?: readonly { id: string }[]) => rows?.map((row) => row.id);

describe("replyView (#224)", () => {
	test("a reply six deep has everything it answers above it", () => {
		const view = replyView(THREAD, "e");
		expect(ids(view?.ancestors)).toEqual(["t1", "a", "b", "c", "d"]);
		expect(view?.ancestors.every((above) => above.comment)).toBe(true);
		expect(view?.below).toEqual([]);
	});

	test("below a reply is only what answers it, at any depth", () => {
		expect(ids(replyView(THREAD, "b")?.below)).toEqual(["c", "d", "e"]);
		expect(ids(replyView(THREAD, "a")?.below)).toEqual([
			"b",
			"c",
			"d",
			"a2",
			"e",
		]);
	});

	test("a top-level comment has all its replies and nothing above it", () => {
		const view = replyView(THREAD, "t1");
		expect(view?.ancestors).toEqual([]);
		expect(view?.below).toHaveLength(7);
	});

	test("a removed reply between two leaves a gap, not a broken page", () => {
		const items = [
			comment("t1", null, null, [
				comment("a", "t1"),
				comment("c", "t1", "gone"),
				comment("d", "t1", "c"),
			]),
		];
		const view = replyView(items, "d");
		expect(ids(view?.ancestors)).toEqual(["t1", "gone", "c"]);
		expect(view?.ancestors[1]?.comment).toBeUndefined();
		expect(ids(replyView(items, "t1")?.below)).toEqual(["a", "c", "d"]);
	});

	test("a loop in the data ends", () => {
		const items = [
			comment("t1", null, null, [
				comment("a", "t1", "b"),
				comment("b", "t1", "a"),
			]),
		];
		expect(ids(replyView(items, "a")?.ancestors)).toEqual(["b"]);
	});

	test("null for a reply that is not there", () => {
		expect(replyView(THREAD, "nope")).toBeNull();
	});

	test("the flat list keeps each comment with its replies", () => {
		expect(ids(flatReplies(THREAD))?.slice(-2)).toEqual(["t2", "z"]);
	});
});
