// The reply count of a thread is what its page lists: replies at any depth,
// without the deleted ones and without a branch whose top comment is deleted.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { ForumCommentModel, ForumThreadModel, mongoose } from "@hype/db";

import { testDatabaseUrl } from "../../testing/db";
import { listComments } from "./comments";
import { reindexForum } from "./maintenance";
import { hiddenParents } from "./read-state";
import { countReplies } from "./reply-count";

const authorId = new mongoose.Types.ObjectId();
const steamId = "76561198000000043";

beforeAll(async () => {
	await mongoose.connect(testDatabaseUrl("forum_reply_count"), {
		autoIndex: true,
	});
	await Promise.all(
		[ForumCommentModel, ForumThreadModel].map((m) =>
			m.createCollection().then(() => m.syncIndexes())
		)
	);
}, 60_000);

afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
}, 60_000);

const makeThread = async () => {
	const [thread] = await ForumThreadModel.create([
		{ authorId, message: "body", steamId, title: "Count" },
	]);
	if (!thread) {
		throw new Error("no thread");
	}
	return thread._id;
};

const makeReply = async (
	threadId: mongoose.Types.ObjectId,
	rest: {
		createdAt?: Date;
		deleted?: number;
		parentId?: mongoose.Types.ObjectId;
	} = {}
) => {
	const [reply] = await ForumCommentModel.create([
		{ authorId, message: "reply", steamId, threadId, ...rest },
	]);
	if (!reply) {
		throw new Error("no reply");
	}
	return reply._id;
};

describe("the reply count of a thread", () => {
	test("counts nested replies, not deleted ones or a deleted branch", async () => {
		const threadId = await makeThread();
		expect(await countReplies(threadId)).toBe(0);
		const top = await makeReply(threadId);
		await makeReply(threadId, { parentId: top });
		await makeReply(threadId, { parentId: top });
		await makeReply(threadId, { deleted: 1, parentId: top });
		const gone = await makeReply(threadId, { deleted: 2 });
		await makeReply(threadId, { parentId: gone });
		// Another thread's replies are not in it.
		await makeReply(await makeThread());

		expect(await countReplies(threadId)).toBe(3);
		const page = await listComments(String(threadId), null);
		const listed = page.items.flatMap((c) => [c, ...c.replies]);
		expect(listed).toHaveLength(3);
		expect(page.total).toBe(3);

		await reindexForum();
		const thread = await ForumThreadModel.findById(threadId).lean();
		expect(thread?.commentCount).toBe(3);
	});

	test("leaves out replies under a comment that went with its author", async () => {
		const threadId = await makeThread();
		const createdAt = new Date(Date.now() + 60_000);
		const top = await makeReply(threadId, { createdAt });
		const gone = await makeReply(threadId);
		const under = await makeReply(threadId, {
			createdAt: new Date(Date.now() + 120_000),
			parentId: gone,
		});
		await ForumCommentModel.deleteOne({ _id: gone });

		expect(await countReplies(threadId)).toBe(1);
		const page = await listComments(String(threadId), null);
		expect(page.total).toBe(1);
		const hidden = await hiddenParents([top, gone], []);
		expect([...hidden]).toEqual([String(gone)]);

		await reindexForum();
		const thread = await ForumThreadModel.findById(threadId).lean();
		expect(thread?.commentCount).toBe(1);
		expect(thread?.lastActivityAt).toEqual(createdAt);
		// The reply itself stays as its author wrote it.
		expect(await ForumCommentModel.exists({ _id: under })).not.toBeNull();
	});
});

describe("the nightly reindex", () => {
	test("shows an imported reply that was saved under another reply", async () => {
		const threadId = await makeThread();
		const top = await makeReply(threadId);
		const first = await makeReply(threadId, { parentId: top });
		const second = await makeReply(threadId, { parentId: first });
		const third = await makeReply(threadId, { parentId: second });
		const listed = async () => {
			const page = await listComments(String(threadId), null);
			return page.items.flatMap((c) => [c, ...c.replies]).length;
		};
		expect(await listed()).toBe(2);

		await reindexForum();
		expect(await listed()).toBe(4);
		const thread = await ForumThreadModel.findById(threadId).lean();
		expect(thread?.commentCount).toBe(4);
		const saved = async (id: mongoose.Types.ObjectId) => {
			const reply = await ForumCommentModel.findById(id).lean();
			return [String(reply?.parentId), String(reply?.inReplyToId)];
		};
		expect(await saved(second)).toEqual([String(top), String(first)]);
		expect(await saved(third)).toEqual([String(top), String(second)]);
		// A plain reply stays as it was, and a second run changes nothing.
		await reindexForum();
		expect(await saved(first)).toEqual([String(top), "undefined"]);
		expect(await saved(third)).toEqual([String(top), String(second)]);
	});

	test("puts the last activity at the newest reply that shows", async () => {
		const threadId = await makeThread();
		const later = (minutes: number) => new Date(Date.now() + minutes * 60_000);
		const createdAt = later(1);
		await makeReply(threadId, { createdAt });
		const gone = await makeReply(threadId, { createdAt: later(2), deleted: 1 });
		await makeReply(threadId, { createdAt: later(3), parentId: gone });

		await reindexForum();
		const thread = await ForumThreadModel.findById(threadId).lean();
		expect(thread?.lastActivityAt).toEqual(createdAt);
	});
});
