// Forum threads between the posts of the main feed: every thread is on exactly
// one page, also one made between the last post of a page and the first post of
// the next.
import { beforeEach, expect, test } from "bun:test";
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
