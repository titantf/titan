// Votes of the Voting Board in the bell (#262) against the local replica set
// (throwaway db): who hears of a new vote and of its result, and that nobody
// hears twice. Polls in threads: forum-polls.test.ts.
// Run: cd apps/server && bun test src/services/vote-notices/vote-notices.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import {
	BlockModel,
	createDb,
	mongoose,
	NotificationModel,
	ProfileModel,
	PushOnceModel,
	VoteModel,
	VoteNoticeModel,
	VoteOptionModel,
	VoteResultModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { failOnCall } from "../market/testing/failpoint";
import { announceLater } from "./announce";
import { ACTIVE_MS, ANNOUNCE_EVERY_MS, runVoteNotices, SETTLE_MS } from "./run";
import { VOTE_NOTICES_SEED_ID } from "./seed";
import { NOTICE_PAGE, type ObjectId, resultLine } from "./subject";

const HOUR = 60 * 60_000;
const later = (ms: number) => new Date(Date.now() + ms);
/** When a vote made now is announced. */
const settled = () => later(SETTLE_MS + 1000);

let seq = 0;
const profileRow = (extra: Record<string, unknown> = {}) => {
	seq += 1;
	return {
		lastSeenWebAt: new Date(),
		name: `voter${seq}`,
		steamId: String(76_561_198_400_000_000n + BigInt(seq)),
		userId: new mongoose.Types.ObjectId(),
		...extra,
	};
};

async function player(extra: Record<string, unknown> = {}): Promise<ObjectId> {
	const row = profileRow(extra);
	await ProfileModel.create(row);
	return row.userId;
}

/** A vote with two options, handed to the job like createVote does. */
async function vote(
	userId: ObjectId,
	extra: Record<string, unknown> = {}
): Promise<{ id: ObjectId; options: ObjectId[] }> {
	const { _id: id } = await VoteModel.create({
		endsAt: later(HOUR),
		title: "Which map next?",
		userId,
		...extra,
	});
	const options = await VoteOptionModel.insertMany([
		{ position: 0, text: "Dustbowl", voteId: id },
		{ position: 1, text: "Badlands", voteId: id },
	]);
	await withTransaction((session) => announceLater("vote", id, session));
	return { id, options: options.map((option) => option._id) };
}

const cast = (voteId: ObjectId, userId: ObjectId, optionIds: ObjectId[]) =>
	VoteResultModel.insertMany(
		optionIds.map((optionId, ballotIndex) => ({
			ballotIndex,
			optionId,
			userId,
			voteId,
		}))
	);

const told = async (type: "vote.new" | "vote.result") =>
	(await NotificationModel.find({ type }).lean())
		.map((row) => String(row.recipientId))
		.sort();
const ids = (...users: ObjectId[]) => users.map(String).sort();

beforeAll(async () => {
	await createDb({ DATABASE_URL: SERVER_TEST_DB_URL, NODE_ENV: "test" });
	await resetTestDatabase();
	await Promise.all([
		PushOnceModel.init(),
		VoteNoticeModel.init(),
		VoteResultModel.init(),
	]);
}, 60_000);

beforeEach(async () => {
	await Promise.all([
		BlockModel.deleteMany({}),
		NotificationModel.deleteMany({}),
		ProfileModel.deleteMany({}),
		PushOnceModel.deleteMany({}),
		VoteModel.deleteMany({}),
		VoteNoticeModel.deleteMany({}),
		VoteOptionModel.deleteMany({}),
		VoteResultModel.deleteMany({}),
	]);
	// The one-time step is over, but for the test about it.
	await runVoteNotices();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("a new vote", () => {
	test("is told once to every active player who wants it, not the author", async () => {
		const author = await player();
		const reader = await player();
		const blocker = await player();
		await player({ notificationPrefs: { newVotes: false } });
		await player({ lastSeenWebAt: new Date(Date.now() - ACTIVE_MS - HOUR) });
		await BlockModel.create({ blockedId: author, blockerId: blocker });
		// Results off is another switch.
		const other = await player({ notificationPrefs: { voteResults: false } });
		const { id } = await vote(author);

		const now = settled();
		const first = await runVoteNotices({ now });
		expect(first.told).toBe(2);
		expect((await runVoteNotices({ now })).told).toBe(0);
		expect(await told("vote.new")).toEqual(ids(reader, other));

		const row = await NotificationModel.findOne({ recipientId: reader }).lean();
		expect(row).toMatchObject({
			category: "activity",
			payload: {
				href: `/forum/votes/${String(id)}`,
				voteId: String(id),
			},
			push: false,
			title: "New vote",
		});
		expect(row?.message).toEndWith(' started a vote: "Which map next?"');
	});

	test("waits a moment, and one deleted by then is never told", async () => {
		const author = await player();
		await player();
		const { id } = await vote(author);
		expect((await runVoteNotices()).told).toBe(0);
		await VoteModel.updateOne({ _id: id }, { $set: { deleted: true } });
		expect((await runVoteNotices({ now: settled() })).told).toBe(0);
		expect(await VoteNoticeModel.countDocuments()).toBe(0);
	});

	test("two runs at once tell everybody once", async () => {
		const author = await player();
		const readers = [await player(), await player(), await player()];
		await vote(author);
		const now = settled();
		await Promise.all([runVoteNotices({ now }), runVoteNotices({ now })]);
		await runVoteNotices({ now });
		expect(await told("vote.new")).toEqual(ids(...readers));
	});

	test("a run that stopped half way goes on after its last page", async () => {
		const author = await player();
		const before = await player();
		const after = await player();
		const { id } = await vote(author);
		await VoteNoticeModel.updateOne(
			{ subjectId: id },
			{ $set: { cursor: before, phase: "telling" } }
		);
		await runVoteNotices({ now: settled() });
		expect(await told("vote.new")).toEqual(ids(after));
	});

	test("one that fails does not keep back a newer one (#6139)", async () => {
		const first = await player();
		const second = await player();
		await vote(first);
		await vote(second);
		const now = settled();
		const armed = failOnCall(NotificationModel, "insertMany");
		try {
			await expect(runVoteNotices({ now })).rejects.toThrow(
				"1 votes or polls could not be told"
			);
		} finally {
			armed.restore();
		}
		// Each hears of the other's vote; the older vote was not told.
		expect(await told("vote.new")).toEqual(ids(first));

		expect((await runVoteNotices({ now })).told).toBe(1);
		expect(await told("vote.new")).toEqual(ids(first, second));
	});

	test("reaches players beyond the first page", async () => {
		const author = await player();
		const many = Array.from({ length: NOTICE_PAGE + 5 }, () => profileRow());
		await ProfileModel.insertMany(many);
		await vote(author);
		expect((await runVoteNotices({ now: settled() })).told).toBe(many.length);
		const recipients = await NotificationModel.distinct("recipientId");
		expect(recipients).toHaveLength(many.length);
	}, 30_000);

	test("an author has one announced a day, a featured one always", async () => {
		const author = await player();
		await player();
		await vote(author, { endsAt: null });
		await vote(author, { endsAt: null });
		const now = settled();
		expect((await runVoteNotices({ now })).told).toBe(1);
		await vote(author, { endsAt: null, official: true });
		expect((await runVoteNotices({ now })).told).toBe(1);

		await vote(author, { endsAt: null });
		const nextDay = new Date(now.getTime() + ANNOUNCE_EVERY_MS + 1000);
		expect((await runVoteNotices({ now: nextDay })).told).toBe(1);
	});
});

describe("the result", () => {
	test("goes once to each voter who wants it, also with several options", async () => {
		const author = await player();
		const both = await player();
		// Voting is enough: no visit in the last month is needed.
		const away = await player({ lastSeenWebAt: new Date(0) });
		const off = await player({ notificationPrefs: { voteResults: false } });
		await player();
		const { id, options } = await vote(author);
		const [dustbowl, badlands] = options;
		if (!(dustbowl && badlands)) {
			throw new Error("no options");
		}
		await cast(id, both, [dustbowl, badlands]);
		await cast(id, away, [dustbowl]);
		await cast(id, off, [dustbowl]);
		await cast(id, author, [dustbowl]);
		await runVoteNotices({ now: settled() });
		expect(await told("vote.result")).toEqual([]);

		const now = later(HOUR + 1000);
		await Promise.all([runVoteNotices({ now }), runVoteNotices({ now })]);
		await runVoteNotices({ now });
		expect(await told("vote.result")).toEqual(ids(author, both, away));
		expect(await VoteNoticeModel.countDocuments()).toBe(0);
		const row = await NotificationModel.findOne({ type: "vote.result" }).lean();
		expect(row?.message).toBe(
			'Dustbowl won with 80% of the votes: "Which map next?"'
		);
		expect(row?.push).toBe(false);
	});

	test("the author who closed it is not told", async () => {
		const author = await player();
		const voter = await player();
		const { id, options } = await vote(author, { endsAt: null });
		await cast(id, voter, options.slice(0, 1));
		await cast(id, author, options.slice(0, 1));
		await runVoteNotices({ now: settled() });
		await VoteModel.updateOne({ _id: id }, { $set: { result: "closed" } });
		await runVoteNotices({ now: settled() });
		expect(await told("vote.result")).toEqual(ids(voter));
	});

	test("a vote of the old site reads as on its page, without its escapes", async () => {
		const author = await player();
		const voter = await player();
		const { id } = await vote(author, {
			legacyId: 7,
			title: String.raw`What\'s the best map?`,
		});
		const option = await VoteOptionModel.create({
			legacyId: 8,
			position: 2,
			text: String.raw`It\'s Dustbowl`,
			voteId: id,
		});
		await cast(id, voter, [option._id]);
		await runVoteNotices({ now: later(HOUR + 1000) });
		await runVoteNotices({ now: later(HOUR + 1000) });
		const row = await NotificationModel.findOne({ type: "vote.result" }).lean();
		expect(row?.message).toBe(
			`It's Dustbowl won with 100% of the votes: "What's the best map?"`
		);
	});

	test("a deleted vote has none", async () => {
		const author = await player();
		const voter = await player();
		const { id, options } = await vote(author);
		await cast(id, voter, options.slice(0, 1));
		await runVoteNotices({ now: settled() });
		await VoteModel.updateOne({ _id: id }, { $set: { deleted: true } });
		await runVoteNotices({ now: later(2 * HOUR) });
		expect(await told("vote.result")).toEqual([]);
		expect(await VoteNoticeModel.countDocuments()).toBe(0);
	});

	test("votes from before the job: open ones get a result, closed ones nothing", async () => {
		const author = await player();
		const voter = await player();
		const open = await vote(author, { title: "Still open" });
		const closed = await vote(author, { endsAt: later(-HOUR), title: "Over" });
		await cast(open.id, voter, open.options.slice(0, 1));
		await cast(closed.id, voter, closed.options.slice(0, 1));
		await VoteNoticeModel.deleteMany({});
		await mongoose.connection
			.collection<{ _id: string }>("data_migrations")
			.deleteOne({ _id: VOTE_NOTICES_SEED_ID });

		await runVoteNotices();
		await runVoteNotices({ now: later(2 * HOUR) });
		const rows = await NotificationModel.find().lean();
		expect(rows.map((row) => [row.type, row.message])).toEqual([
			["vote.result", 'Dustbowl won with 100% of the votes: "Still open"'],
		]);
	});
});

describe("resultLine", () => {
	const line = (...votes: number[]) =>
		resultLine(
			votes.map((count, index) => ({ name: `Map ${index}`, votes: count })),
			votes.reduce((sum, count) => sum + count, 0)
		);
	test("names the winner, a tie, or neither", () => {
		expect(line(5, 3)).toBe("Map 0 won with 63% of the votes");
		expect(line(2, 2, 0)).toBe("A tie between 2 options with 50% each");
		expect(line(0, 0)).toBe("The vote has ended");
		expect(line()).toBe("The vote has ended");
	});
});
