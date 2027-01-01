// What account deletion does in the forum: the poll of a thread stays with the
// thread (#6446), and a thread does not count replies that left it (#6447).
//
// Run: bun test src/services/core/account-data/forum-content.test.ts
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	ForumCommentModel,
	ForumThreadModel,
	mongoose,
	PollModel,
	PollOptionModel,
	PollVoteModel,
} = await import("@hype/db");
await import("../../../services");
const { eraseAccount } = await import("./delete");

setDefaultTimeout(60_000);

type Id = InstanceType<typeof mongoose.Types.ObjectId>;

let seq = 0;
function player() {
	seq += 1;
	const id = new mongoose.Types.ObjectId();
	return { id, steamId: String(76_561_198_680_000_000n + BigInt(seq)) };
}
type Player = ReturnType<typeof player>;

const erase = async (who: Player) => {
	const tally = await eraseAccount({ steamId: who.steamId, userId: who.id });
	expect(tally.failed).toEqual([]);
	return tally;
};

const makeThread = async (who: Player, pollId?: Id) => {
	const thread = await ForumThreadModel.create({
		authorId: who.id,
		message: "body",
		pollId,
		steamId: who.steamId,
		title: "A thread",
	});
	return thread._id;
};

const at = (minutes: number) => new Date(Date.now() + minutes * 60_000);

const reply = async (
	who: Player,
	threadId: Id,
	minutes: number,
	parentId?: Id
) => {
	const comment = await ForumCommentModel.create({
		authorId: who.id,
		createdAt: at(minutes),
		message: "reply",
		parentId,
		steamId: who.steamId,
		threadId,
	});
	return comment._id;
};

/** A poll of `who` with one option, and a vote of `voter` on it. */
const makePoll = async (who: Player, voter: Player) => {
	const poll = await PollModel.create({
		question: "Which map?",
		steamId: who.steamId,
		userId: who.id,
	});
	const option = await PollOptionModel.create({
		name: "Dustbowl",
		pollId: poll._id,
	});
	await PollVoteModel.create({
		optionId: option._id,
		pollId: poll._id,
		userId: voter.id,
	});
	return poll._id;
};

const rowsOf = async (pollId: Id) => [
	await PollModel.countDocuments({ _id: pollId }),
	await PollOptionModel.countDocuments({ pollId }),
	await PollVoteModel.countDocuments({ pollId }),
];

beforeAll(async () => {
	await resetTestDatabase();
	await ForumCommentModel.createCollection();
	await ForumCommentModel.syncIndexes();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

test("the poll of a thread stays, one under an activity post goes", async () => {
	const [gone, other] = [player(), player()];
	const inThread = await makePoll(gone, other);
	const threadId = await makeThread(gone, inThread);
	await PollModel.updateOne({ _id: inThread }, { $set: { threadId } });
	// An imported one does not name its thread until the nightly reindex.
	const imported = await makePoll(gone, other);
	await makeThread(gone, imported);
	const underPost = await makePoll(gone, other);
	const ofOther = await makePoll(other, other);

	await erase(gone);
	expect(await rowsOf(inThread)).toEqual([1, 1, 1]);
	expect(await rowsOf(imported)).toEqual([1, 1, 1]);
	expect(await rowsOf(underPost)).toEqual([0, 0, 0]);
	expect(await rowsOf(ofOther)).toEqual([1, 1, 1]);
	const poll = await PollModel.findById(inThread).lean();
	expect(poll?.question).toBe("Which map?");
	expect(poll?.steamId).not.toBe(gone.steamId);

	// A second run takes nothing more.
	await erase(gone);
	expect(await rowsOf(imported)).toEqual([1, 1, 1]);
});

test("a thread counts the replies that are left and loses a lost answer", async () => {
	const [gone, other] = [player(), player()];
	const threadId = await makeThread(other);
	await reply(other, threadId, 1);
	const top = await reply(gone, threadId, 2);
	// Off the page with the comment it answers.
	const under = await reply(other, threadId, 3, top);
	await ForumThreadModel.updateOne(
		{ _id: threadId },
		{
			$set: {
				answerId: under,
				answeredAt: new Date(),
				answeredById: other.id,
				commentCount: 3,
				lastActivityAt: at(3),
			},
		}
	);
	const elsewhere = await makeThread(other);
	const kept = await reply(other, elsewhere, 1);
	await reply(gone, elsewhere, 2);
	await ForumThreadModel.updateOne(
		{ _id: elsewhere },
		{ $set: { answerId: kept, commentCount: 2 } }
	);

	expect((await erase(gone)).deleted.forum_comments).toBe(2);
	const thread = await ForumThreadModel.findById(threadId).lean();
	const newest = await ForumCommentModel.findOne({
		parentId: null,
		threadId,
	}).lean();
	expect(thread?.commentCount).toBe(1);
	expect(thread?.lastActivityAt).toEqual(newest?.createdAt);
	expect(thread?.answerId).toBeUndefined();
	expect(thread?.answeredAt).toBeUndefined();

	const second = await ForumThreadModel.findById(elsewhere).lean();
	expect(second?.commentCount).toBe(1);
	expect(String(second?.answerId)).toBe(String(kept));

	// A second run finds nothing more to take off.
	expect((await erase(gone)).deleted.forum_comments).toBeUndefined();
});
