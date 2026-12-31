// Forum threads between the posts of the main feed: every thread is on exactly
// one page, also one made between the last post of a page and the first post of
// the next.
import { beforeEach, expect, test } from "bun:test";
import { FILTER_KINDS, NO_FILTER } from "@hype/contracts/feed-kinds";
import { ForumThreadModel, mongoose, PostModel } from "@hype/db";

import { clearTestDatabase } from "../../testing/db";
import { setupTestDb } from "../commerce/test-helpers";
import { player } from "../farm/test-helpers";
import { listFeed } from "./feed";
import { createPost } from "./posts";

setupTestDb("feed-threads");
beforeEach(clearTestDatabase);

const HOUR = 3_600_000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR);

test("a thread made between two pages is on the second", async () => {
	const author = { ...(await player()), name: "ft-op", role: "user" };
	const post = async (hours: number) => {
		const { postId } = await createPost(author, `post ${hours}`);
		// Past mongoose, which never changes the date a post was made.
		await PostModel.collection.updateOne(
			{ _id: new mongoose.Types.ObjectId(postId) },
			{ $set: { createdAt: ago(hours) } }
		);
	};
	const thread = (title: string, hours: number) =>
		ForumThreadModel.create({
			authorId: author.userId,
			createdAt: ago(hours),
			lastActivityAt: ago(hours),
			message: title,
			steamId: author.steamId,
			title,
		});
	await post(2);
	await post(4);
	await post(6);
	await post(8);
	await thread("newest", 1);
	await thread("in the first page", 3);
	await thread("between the pages", 5);
	await thread("in the second page", 7);

	const first = await listFeed({ limit: 2 }, null);
	expect(first.threads.map((t) => t.title)).toEqual([
		"newest",
		"in the first page",
	]);
	expect(first.nextCursor).not.toBeNull();
	const second = await listFeed(
		{ cursor: first.nextCursor ?? undefined, limit: 2 },
		null
	);
	expect(second.threads.map((t) => t.title)).toEqual([
		"between the pages",
		"in the second page",
	]);
});

/** One post at each of these hours ago. */
const postsAt = (hours: number[]) =>
	PostModel.create(
		hours.map((h) => ({
			createdAt: ago(h),
			kind: "user" as const,
			message: `post ${h}`,
		}))
	);

/** One thread at each of these hours ago, with the hours as its title. */
async function threadsAt(hours: number[]) {
	const { steamId, userId } = await player();
	await ForumThreadModel.create(
		hours.map((h) => ({
			authorId: userId,
			createdAt: ago(h),
			lastActivityAt: ago(h),
			message: "text",
			steamId,
			title: String(h),
		}))
	);
}

test("many threads between two posts are all there, over more pages", async () => {
	await postsAt([1, 100, 200]);
	const hours = Array.from({ length: 70 }, (_, i) => i + 2);
	await threadsAt([...hours, 300]);

	const posts: string[] = [];
	const threads: string[] = [];
	let cursor: string | undefined;
	for (let pages = 0; pages < 10; pages += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: each page follows from the one before
		const page = await listFeed({ cursor, limit: 2 }, null);
		expect(page.threads.length).toBeLessThanOrEqual(30);
		posts.push(...page.items.map((item) => item.message));
		threads.push(...page.threads.map((t) => t.title));
		cursor = page.nextCursor ?? undefined;
		if (!cursor) {
			break;
		}
	}
	expect(cursor).toBeUndefined();
	expect(threads).toEqual([...hours, 300].map(String));
	expect(posts).toEqual(["post 1", "post 100", "post 200"]);
});

test("a feed filtered down to forum threads has them", async () => {
	await postsAt([1]);
	await threadsAt([2, 3]);
	const off = FILTER_KINDS.filter((kind) => kind !== "thread_new");
	const choice = { ...NO_FILTER, off };
	const page = await listFeed({ choice, limit: 2 }, null);
	expect(page.items).toEqual([]);
	expect(page.threads.map((t) => t.title)).toEqual(["2", "3"]);
	expect(page.nextCursor).toBeNull();
});
