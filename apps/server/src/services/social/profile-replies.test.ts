// A profile's Replies tab (#965): the player's replies on other people's
// posts, newest first, without replies under their own, removed or unseen
// posts, paged by cursor.
import { beforeEach, describe, expect, test } from "bun:test";
import { GuildMemberModel, mongoose, PostModel, ReplyModel } from "@hype/db";

import { clearTestDatabase } from "../../testing/db";
import { setupTestDb } from "../commerce/test-helpers";
import { player } from "../farm/test-helpers";
import { setBlock } from "./blocks";
import { addComment } from "./comments";
import { listFeed } from "./feed";
import { createPost } from "./posts";
import { listProfileReplies } from "./profile-replies";

setupTestDb("profile-replies");
beforeEach(clearTestDatabase);

const { ObjectId } = mongoose.Types;

const viewer = async (name: string) => ({
	...(await player()),
	name,
	role: "user",
});

/** A comment written straight to the store, `minutesAgo` before now. */
const reply = (
	authorId: mongoose.Types.ObjectId,
	postId: string | mongoose.Types.ObjectId,
	message: string,
	minutesAgo: number
) =>
	ReplyModel.create({
		authorId,
		createdAt: new Date(Date.now() - minutesAgo * 60_000),
		message,
		postId: new ObjectId(String(postId)),
	});

const messages = (page: Awaited<ReturnType<typeof listProfileReplies>>) =>
	page.items.map((item) => item.reply.message);

describe("profile replies", () => {
	test("replies on others' posts, newest first, with the post they answer", async () => {
		const writer = await viewer("replier");
		const op = await viewer("op");
		const { postId } = await createPost(op, "the post");
		const { postId: own } = await createPost(writer, "my own post");
		await addComment(writer, postId, "first");
		await addComment(writer, own, "on my own post");
		const { comment: top } = await addComment(op, postId, "op answers");
		await addComment(writer, postId, "second", top.id);

		const page = await listProfileReplies(writer.userId, null, undefined, 10);
		expect(messages(page)).toEqual(["second", "first"]);
		expect(page.nextCursor).toBeNull();
		const [newest] = page.items;
		expect(newest?.post.id).toBe(postId);
		expect(newest?.post.author?.id).toBe(op.id);
		expect(newest?.post.commentCount).toBe(3);
		expect(newest?.reply.replyTo).toBe(top.id);
	});

	test("replies under removed posts and removed replies are left out", async () => {
		const writer = await viewer("replier-2");
		const op = await viewer("op-2");
		const { postId: kept } = await createPost(op, "still here");
		const { postId: gone } = await createPost(op, "about to go");
		await reply(writer.userId, kept, "kept", 3);
		await reply(writer.userId, gone, "under a removed post", 2);
		const removed = await reply(writer.userId, kept, "removed reply", 1);
		await PostModel.updateOne({ _id: gone }, { deleted: 1 });
		await ReplyModel.updateOne({ _id: removed._id }, { deleted: 2 });

		const page = await listProfileReplies(writer.userId, null, undefined, 10);
		expect(messages(page)).toEqual(["kept"]);
	});

	test("a guild-only post's replies show to its guild's members alone", async () => {
		const writer = await viewer("replier-3");
		const member = await viewer("member-3");
		const outsider = await viewer("outsider-3");
		const guildId = new ObjectId();
		await GuildMemberModel.create({ guildId, userId: member.userId });
		const secret = await PostModel.create({
			authorId: member.userId,
			guildId,
			guildOnly: true,
			kind: "user",
			message: "members only",
		});
		const { postId: open } = await createPost(member, "for everyone");
		await reply(writer.userId, open, "public reply", 2);
		await reply(writer.userId, secret._id, "guild reply", 1);

		const asMember = await listProfileReplies(
			writer.userId,
			member,
			undefined,
			10
		);
		expect(messages(asMember)).toEqual(["guild reply", "public reply"]);
		const asOutsider = await listProfileReplies(
			writer.userId,
			outsider,
			undefined,
			10
		);
		expect(messages(asOutsider)).toEqual(["public reply"]);
		const signedOut = await listProfileReplies(
			writer.userId,
			null,
			undefined,
			10
		);
		expect(messages(signedOut)).toEqual(["public reply"]);
	});

	test("nothing by a player the viewer blocked, nor under their posts", async () => {
		const writer = await viewer("replier-5");
		const op = await viewer("op-5");
		const other = await viewer("op-6");
		const reader = await viewer("reader");
		const { postId } = await createPost(op, "by a blocked player");
		const { postId: kept } = await createPost(other, "by someone else");
		await reply(writer.userId, postId, "under a blocked post", 2);
		await reply(writer.userId, kept, "kept", 1);
		const read = (who: typeof reader | null) =>
			listProfileReplies(writer.userId, who, undefined, 10);

		await setBlock(reader.userId, op.steamId, true);
		expect(messages(await read(reader))).toEqual(["kept"]);
		expect(messages(await read(null))).toHaveLength(2);

		// Their own profile: no replies and no posts, until the unblock.
		await setBlock(reader.userId, writer.steamId, true);
		expect(await read(reader)).toEqual({ items: [], nextCursor: null });
		const posts = () => listFeed({ authorId: op.id, limit: 10 }, reader);
		expect((await posts()).items).toEqual([]);
		await setBlock(reader.userId, op.steamId, false);
		expect((await posts()).items).toHaveLength(1);
	});

	test("the cursor walks every reply once, skipping own posts", async () => {
		const writer = await viewer("replier-4");
		const op = await viewer("op-4");
		const { postId } = await createPost(op, "busy thread");
		const { postId: own } = await createPost(writer, "mine");
		await Promise.all(
			[1, 2, 3, 4, 5].flatMap((i) => [
				reply(writer.userId, postId, `r${i}`, 10 - i),
				reply(writer.userId, own, `own${i}`, 10 - i),
			])
		);
		const seen: string[] = [];
		let cursor: string | undefined;
		for (let n = 0; n < 5; n += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: each page needs the previous cursor
			const page = await listProfileReplies(writer.userId, null, cursor, 2);
			seen.push(...messages(page));
			if (!page.nextCursor) {
				break;
			}
			cursor = page.nextCursor;
		}
		expect(seen).toEqual(["r5", "r4", "r3", "r2", "r1"]);
	});
});
