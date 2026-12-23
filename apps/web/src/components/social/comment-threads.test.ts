import { describe, expect, test } from "bun:test";

import {
	countReplies,
	groupThreads,
	isPendingComment,
	mentionOf,
	pendingComment,
	replyLabel,
	startReply,
	stopReply,
} from "@/components/social/comment-threads";
import { SAMPLE_FEED_COMMENTS } from "@/components/social/social-samples";
import type { FeedComment } from "@/components/social/types";

const base = SAMPLE_FEED_COMMENTS[0] as FeedComment;
const c = (id: string, replyTo: string | null = null): FeedComment => ({
	...base,
	id,
	replyTo,
});

const shape = (items: FeedComment[]) =>
	groupThreads(items).map((t) => [t.comment.id, t.replies.map((r) => r.id)]);

describe("groupThreads", () => {
	test("replies go under their comment, in order", () => {
		expect(
			shape([c("a"), c("b"), c("a1", "a"), c("b1", "b"), c("a2", "a")])
		).toEqual([
			["a", ["a1", "a2"]],
			["b", ["b1"]],
		]);
	});

	test("a reply to a reply goes under the top comment", () => {
		expect(shape([c("a"), c("a1", "a"), c("a2", "a1")])).toEqual([
			["a", ["a1", "a2"]],
		]);
	});

	test("a reply whose comment is gone shows on its own", () => {
		expect(shape([c("x1", "gone"), c("b")])).toEqual([
			["x1", []],
			["b", []],
		]);
	});

	test("a reply at any depth stays in its conversation (#1416)", () => {
		const deep = [
			c("a"),
			c("a1", "a"),
			{ ...c("a2", "a"), inReplyTo: "a1" },
			{ ...c("a3", "a"), inReplyTo: "a2" },
		];
		expect(shape(deep)).toEqual([["a", ["a1", "a2", "a3"]]]);
	});

	test("on a comment's own page its direct replies are the top ones", () => {
		// The page of a1: what is above it is not in the list.
		const below = [
			{ ...c("a2", "a"), inReplyTo: "a1" },
			{ ...c("a3", "a"), inReplyTo: "a2" },
			{ ...c("a4", "a"), inReplyTo: "a1" },
		];
		expect(shape(below)).toEqual([
			["a2", ["a3"]],
			["a4", []],
		]);
	});

	test("comments from before threads (no replyTo) stay flat", () => {
		// The samples are written without the field, as old answers were.
		const legacy: FeedComment = { ...base, id: "old" };
		expect("replyTo" in legacy).toBe(false);
		expect(shape([legacy, c("new")])).toEqual([
			["old", []],
			["new", []],
		]);
	});
});

describe("countReplies", () => {
	test("counts the direct replies, without held ones", () => {
		const counts = countReplies([
			c("a"),
			c("a1", "a"),
			{ ...c("a2", "a"), inReplyTo: "a1" },
			{ ...c("a3", "a"), awaitingApproval: true },
		]);
		expect([...counts]).toEqual([
			["a", 1],
			["a1", 1],
		]);
	});
});

describe("reply drafts", () => {
	test("a reply puts the mention first and keeps the text", () => {
		expect(startReply("", "", "@ana ")).toBe("@ana ");
		expect(startReply("nice", "", "@ana ")).toBe("@ana nice");
	});

	test("switching who you answer swaps the mention", () => {
		expect(startReply("@ana nice", "@ana ", "@bo ")).toBe("@bo nice");
	});

	test("no second mention when it is already there", () => {
		expect(startReply("@ana hi", "@ana ", "@ana ")).toBe("@ana hi");
	});

	test("a reply to your own comment adds no mention", () => {
		expect(startReply("@ana hi", "@ana ", "")).toBe("hi");
	});

	test("calling the reply off drops the mention only", () => {
		expect(stopReply("@ana hi", "@ana ")).toBe("hi");
		expect(stopReply("hi @ana ", "@ana ")).toBe("hi @ana ");
	});

	test("the mention is by account, with or without a username (#770)", () => {
		const id = base.author.steamId;
		const ana = { ...base.author, name: "Ana B", username: "ana" };
		const noName = { ...base.author, name: "Poot Man", username: null };
		expect(mentionOf(ana)).toBe(`@[Ana B](/u/${id}) `);
		expect(replyLabel(ana)).toBe("@ana");
		expect(mentionOf(noName)).toBe(`@[Poot Man](/u/${id}) `);
		expect(replyLabel(noName)).toBe("Poot Man");
		expect(startReply("hi", "", mentionOf(noName))).toBe(
			`@[Poot Man](/u/${id}) hi`
		);
	});

	test("an author with no account id falls back to the username", () => {
		const guest = { ...base.author, steamId: "", username: "ana" };
		expect(mentionOf(guest)).toBe("@ana ");
		expect(mentionOf({ ...guest, username: null })).toBe("");
	});
});

describe("pendingComment", () => {
	test("is marked pending and has a fresh id each time", () => {
		const one = pendingComment({
			author: base.author,
			message: "hi",
			postId: "p",
			replyTo: null,
		});
		const two = pendingComment({
			author: base.author,
			message: "hi",
			postId: "p",
			replyTo: "a",
		});
		expect(isPendingComment(one)).toBe(true);
		expect(isPendingComment(base)).toBe(false);
		expect(one.id).not.toBe(two.id);
		expect(two.replyTo).toBe("a");
	});
});
