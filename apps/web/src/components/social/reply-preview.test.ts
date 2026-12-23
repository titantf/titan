import { describe, expect, test } from "bun:test";

import {
	moreRepliesLabel,
	previewReplies,
} from "@/components/social/reply-preview";
import { SAMPLE_FEED_COMMENTS } from "@/components/social/social-samples";
import type { FeedComment } from "@/components/social/types";

const base = SAMPLE_FEED_COMMENTS[0] as FeedComment;
const by = (id: string) => ({ ...base.author, id });
const reply = (
	id: string,
	inReplyTo: string,
	more: Partial<FeedComment> = {}
): FeedComment => ({
	...base,
	author: by("someone"),
	id,
	inReplyTo,
	replyTo: "top",
	...more,
});
const top: FeedComment = { ...base, id: "top" };
const none: ReadonlySet<string> = new Set();

const show = (
	replies: FeedComment[],
	more: Partial<Parameters<typeof previewReplies>[0]> = {}
) => {
	const preview = previewReplies({
		comment: top,
		mine: none,
		replies,
		...more,
	});
	return { ...preview, shown: preview.shown.map((r) => r.id) };
};

/** r1 answers the comment, r2 answers r1, and so on. */
const chain = (length: number) =>
	Array.from({ length }, (_, i) => reply(`r${i + 1}`, i ? `r${i}` : "top"));

describe("previewReplies", () => {
	test("a short conversation shows whole", () => {
		expect(show(chain(2))).toMatchObject({ more: 0, shown: ["r1", "r2"] });
	});

	test("the rest of a deep one is on the page of the last shown reply", () => {
		expect(show(chain(6))).toMatchObject({
			more: 4,
			openId: "r2",
			shown: ["r1", "r2"],
		});
	});

	test("replies beside the chain are on the comment's page", () => {
		const replies = [...chain(2), reply("side", "top")];
		expect(show(replies)).toMatchObject({ more: 1, openId: "top" });
	});

	test("the linked reply shows, however deep it is", () => {
		expect(show(chain(6), { linked: "comment-r5" })).toMatchObject({
			more: 1,
			openId: "r5",
			shown: ["r1", "r2", "r3", "r4", "r5"],
		});
	});

	test("so does the viewer's own new reply", () => {
		const replies = [...chain(2), reply("side", "top"), reply("own", "side")];
		expect(show(replies, { mine: new Set(["own"]) }).shown).toEqual([
			"side",
			"own",
		]);
	});

	test("the post author's answer comes before others", () => {
		const replies = [
			reply("first", "top"),
			reply("author", "top", { author: by("op") }),
		];
		expect(show(replies, { authorId: "op" })).toMatchObject({
			more: 1,
			shown: ["author"],
		});
	});

	test("held replies are apart and not counted", () => {
		const replies = [...chain(1), reply("h", "r1", { awaitingApproval: true })];
		const preview = show(replies);
		expect(preview.held.map((r) => r.id)).toEqual(["h"]);
		expect(preview.more).toBe(0);
	});

	test("a reply whose parent is gone sits under the comment", () => {
		expect(show([reply("orphan", "gone")]).shown).toEqual(["orphan"]);
	});
});

test("moreRepliesLabel", () => {
	expect(moreRepliesLabel(1)).toBe("Show 1 more reply");
	expect(moreRepliesLabel(4)).toBe("Show 4 more replies");
});
