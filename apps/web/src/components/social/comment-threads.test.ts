import { describe, expect, test } from "bun:test";

import {
	groupThreads,
	isPendingComment,
	mentionOf,
	pendingComment,
	replyLabel,
	startReply,
	stopReply,
} from "./comment-threads";
import { SAMPLE_FEED_COMMENTS } from "./social-samples";
import type { FeedComment } from "./types";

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

	test("the mention is the username; a player without one gets no mention", () => {
		const ana = { ...base.author, name: "Ana B", username: "ana" };
		const noName = { ...base.author, name: "Poot Man", username: null };
		expect(mentionOf(ana)).toBe("@ana ");
		expect(replyLabel(ana)).toBe("@ana");
		expect(mentionOf(noName)).toBe("");
		expect(replyLabel(noName)).toBe("Poot Man");
		expect(startReply("hi", "", mentionOf(noName))).toBe("hi");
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
