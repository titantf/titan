// Who the forum tells about a thread or a like, against the local replica set
// (throwaway db).
// Run: cd apps/server && bun test src/services/forum/notices.test.ts
import { afterAll, beforeAll, expect, test } from "bun:test";
import {
	createDb,
	ForumCommentModel,
	ForumThreadModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	UserModel,
} from "@hype/db";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { createComment, deleteComment, toggleCommentLike } from "./comments";
import type { Viewer } from "./shared";
import { createThread, deleteThread } from "./threads";

let seq = 0;
async function makeUser(
	role = "user"
): Promise<Viewer & { steamId: string; name: string }> {
	seq += 1;
	const steamId = String(76_561_198_000_000_000n + BigInt(seq));
	const name = `user${seq}`;
	const userId = new mongoose.Types.ObjectId();
	await UserModel.create({
		_id: userId,
		email: `${steamId}@steam.invalid`,
		name,
		role,
		steamId,
	});
	await ProfileModel.create({ name, steamId, userId });
	return { id: String(userId), name, role, steamId };
}

beforeAll(async () => {
	await createDb({ DATABASE_URL: SERVER_TEST_DB_URL, NODE_ENV: "test" });
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

test("a name in a quoted line is not told, the author's own is (#4476)", async () => {
	const [author, quoted, named] = [
		await makeUser(),
		await makeUser(),
		await makeUser(),
	];
	await createThread(author, {
		message: `> @${quoted.steamId} look at this\n\n@${named.steamId} what do you think?`,
		tagIds: [],
		title: "quoting",
	});
	const told = (recipientId: string) =>
		NotificationModel.countDocuments({ recipientId, type: "forum.mention" });
	expect(await told(named.id)).toBe(1);
	expect(await told(quoted.id)).toBe(0);
});

test("a deleted reply or thread leaves every inbox", async () => {
	const author = await makeUser();
	const fan = await makeUser();
	const staff = await makeUser("mod");
	const { id } = await createThread(author, {
		message: "hello",
		tagIds: [],
		title: "going",
	});
	const told = async () => {
		const rows = await NotificationModel.find({
			"payload.threadId": id,
		}).lean();
		return [...new Set(rows.map((n) => n.payload.commentId ?? n.type))].sort();
	};
	const top = await createComment(fan, id, { content: "first" });
	const reply = await createComment(author, id, {
		content: `!reply ${top.comment.id} second`,
	});
	const other = await createComment(fan, id, { content: "third" });
	await toggleCommentLike(author, top.comment.id, true);
	expect(await told()).toEqual(
		[top.comment.id, reply.comment.id, other.comment.id].sort()
	);

	// The reply under it is hidden with it.
	await deleteComment(fan, top.comment.id);
	expect(await told()).toEqual([other.comment.id]);
	// Only the word that staff removed it is left.
	await deleteThread(staff, id);
	expect(await told()).toEqual(["forum.removed"]);
});

test("a comment nobody sees takes no likes (#4477)", async () => {
	const author = await makeUser();
	const fan = await makeUser();
	const { id } = await createThread(author, {
		message: "hello",
		tagIds: [],
		title: "hidden",
	});
	const top = await createComment(author, id, { content: "first" });
	const reply = await createComment(author, id, {
		content: `!reply ${top.comment.id} second`,
	});
	const other = await createComment(author, id, { content: "third" });
	expect(await toggleCommentLike(fan, reply.comment.id, true)).toEqual({
		liked: true,
		likes: 1,
	});

	await ForumCommentModel.updateOne(
		{ _id: top.comment.id },
		{ $set: { deleted: 1 } }
	);
	await expect(
		toggleCommentLike(author, reply.comment.id, true)
	).rejects.toMatchObject({ code: "COMMENT_NOT_FOUND" });
	await ForumThreadModel.updateOne({ _id: id }, { $set: { deleted: 1 } });
	await expect(
		toggleCommentLike(fan, other.comment.id, true)
	).rejects.toMatchObject({ code: "THREAD_NOT_FOUND" });
	expect(
		await NotificationModel.countDocuments({
			recipientId: author.id,
			type: "forum.comment.like",
		})
	).toBe(1);
});
