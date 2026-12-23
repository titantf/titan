// Thread replies in the order asked for, across pages, and the newest one for
// "Jump to latest" (#1237).
import { beforeEach, describe, expect, test } from "bun:test";
import type { ForumReplySort } from "@hype/contracts/forum";
import { FORUM_DELETED, ForumCommentModel, mongoose } from "@hype/db";

import { clearTestDatabase } from "../../testing/db";
import { setupTestDb } from "../commerce/test-helpers";
import { player } from "../farm/test-helpers";
import { listComments } from "./comments";
import { createThread } from "./threads";

setupTestDb("forum-comment-order");
beforeEach(clearTestDatabase);

const START = Date.UTC(2026, 0, 1);

/** A thread with replies `[name, minute, likes, parent name]`. */
async function threadWith(rows: [string, number, number, string?][]) {
	const author = {
		...(await player()),
		name: "co-author",
		role: "user",
	};
	const thread = await createThread(author, {
		message: "body",
		tagIds: [],
		title: "Title",
	});
	const ids = new Map(
		rows.map(([name]) => [name, new mongoose.Types.ObjectId()])
	);
	await ForumCommentModel.insertMany(
		rows.map(([name, minute, likeCount, parent]) => ({
			_id: ids.get(name),
			authorId: new mongoose.Types.ObjectId(author.id),
			createdAt: new Date(START + minute * 60_000),
			likeCount,
			message: name,
			parentId: parent ? ids.get(parent) : undefined,
			steamId: author.steamId,
			threadId: new mongoose.Types.ObjectId(thread.id),
		}))
	);
	const names = new Map([...ids].map(([name, id]) => [String(id), name]));
	return {
		id: thread.id,
		nameOf: (id: string | null | undefined) => names.get(id ?? "") ?? null,
		remove: (name: string) =>
			ForumCommentModel.updateOne(
				{ _id: ids.get(name) },
				{ deleted: FORUM_DELETED.author }
			),
	};
}

/** Every top-level comment in one order, two a page. */
async function walk(
	thread: Awaited<ReturnType<typeof threadWith>>,
	sort?: ForumReplySort
) {
	const seen: (string | null)[] = [];
	let cursor: string | undefined;
	do {
		// biome-ignore lint/performance/noAwaitInLoops: cursor pages are sequential
		const page = await listComments(thread.id, null, {
			cursor,
			limit: 2,
			sort,
		});
		seen.push(...page.items.map((c) => thread.nameOf(c.id)));
		cursor = page.nextCursor ?? undefined;
	} while (cursor && seen.length < 20);
	return seen;
}

describe("reply order", () => {
	test("oldest, newest and most liked, each across pages", async () => {
		const thread = await threadWith([
			["a", 1, 0],
			["b", 2, 5],
			["c", 3, 0],
			["d", 4, 9],
			["e", 5, 5],
		]);
		expect(await walk(thread)).toEqual(["a", "b", "c", "d", "e"]);
		expect(await walk(thread, "oldest")).toEqual(["a", "b", "c", "d", "e"]);
		expect(await walk(thread, "newest")).toEqual(["e", "d", "c", "b", "a"]);
		// The same likes: the later one first.
		expect(await walk(thread, "top")).toEqual(["d", "e", "b", "c", "a"]);
	});

	test("the replies under a comment stay oldest first", async () => {
		const thread = await threadWith([
			["a", 1, 0],
			["b", 2, 0],
			["a1", 3, 0, "a"],
			["a2", 4, 7, "a"],
		]);
		for (const sort of ["newest", "top"] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one order at a time
			const { items } = await listComments(thread.id, null, { sort });
			const a = items.find((c) => thread.nameOf(c.id) === "a");
			expect(a?.replies.map((c) => thread.nameOf(c.id))).toEqual(["a1", "a2"]);
		}
	});
});

describe("newest reply", () => {
	test("is found at any depth, whatever the order, on the first page only", async () => {
		const thread = await threadWith([
			["a", 1, 3],
			["b", 2, 0],
			["c", 3, 0],
			["a1", 4, 0, "a"],
		]);
		const first = await listComments(thread.id, null, { limit: 1 });
		expect(thread.nameOf(first.latestId)).toBe("a1");
		const top = await listComments(thread.id, null, { sort: "top" });
		expect(thread.nameOf(top.latestId)).toBe("a1");
		const second = await listComments(thread.id, null, {
			cursor: first.nextCursor ?? undefined,
			limit: 1,
		});
		expect(second).not.toHaveProperty("latestId");
	});

	test("skips deleted replies and the ones under a deleted comment", async () => {
		const thread = await threadWith([
			["a", 1, 0],
			["b", 2, 0],
			["b1", 3, 0, "b"],
			["c", 4, 0],
		]);
		await thread.remove("c");
		await thread.remove("b");
		const { latestId } = await listComments(thread.id, null);
		expect(thread.nameOf(latestId)).toBe("a");
	});

	test("a thread without replies has none", async () => {
		const thread = await threadWith([]);
		expect((await listComments(thread.id, null)).latestId).toBeNull();
	});
});
