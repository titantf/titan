// Query-plan guards for the ranked feeds (Trending, For You): an order is made
// from the last week alone when that holds enough posts, and a page reads its
// own posts, not the whole stored order.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { type FeedChoice, NO_FILTER } from "@hype/contracts/feed-kinds";
import {
	FeedRankingModel,
	FollowModel,
	mongoose,
	PostModel,
	ProfileModel,
} from "@hype/db";
import { encodeCursor } from "@hype/db/lib/pagination";

import { testDatabaseUrl } from "../../testing/db";
import { profileReads } from "../../testing/profiler";

/** The reads of the posts themselves. */
const POSTS = /\.social_posts$/;

// A profiled suite has a database of its own (testing/db.ts).
const url = testDatabaseUrl("feed_ranked_plans");
process.env.DATABASE_URL = url;
process.env.JOBS_ENABLED = "false";
const { rankForYou, rankTrending } = await import("./feed-ranking");
const { listRankedFeed } = await import("./feed-ranked");

const { ObjectId } = mongoose.Types;
type ObjectIdT = mongoose.Types.ObjectId;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Posts of the last week, and older ones: reading those is above any bound. */
const RECENT = 40;
const OLD = 1500;
const STORED = 500;
const LIMIT = 10;

const now = new Date();
const busy = new ObjectId();
const quiet = new ObjectId();
const fan = { id: String(new ObjectId()), name: "Fan", role: "user" };
const quietFan = { id: String(new ObjectId()), name: "Quiet", role: "user" };
const FOLLOWING: FeedChoice = { ...NO_FILTER, from: "following" };

/** MongoDB may leave a read out of its profile: a miss is measured again. */
const MEASURE_AGAIN = { retry: 2 };

/** A post of `authorId`, `age` ms old, that somebody liked. */
const post = (authorId: ObjectIdT, age: number) => ({
	_id: new ObjectId(),
	authorId,
	commentCount: 0,
	createdAt: new Date(now.getTime() - age),
	deleted: 0,
	kind: "user",
	likeCount: 1,
	message: "A post",
});

const recent = Array.from({ length: RECENT }, (_, i) =>
	post(busy, (i + 1) * HOUR)
);
const old = Array.from({ length: OLD }, (_, i) =>
	post(busy, 10 * DAY + i * HOUR)
);
/** Ten in each window: only the longest holds a page of them. */
const seldom = [5, 20, 80].flatMap((days) =>
	Array.from({ length: 10 }, (_, i) => post(quiet, days * DAY + i * HOUR))
);

const idsOf = (posts: { _id: ObjectIdT }[]) =>
	posts.map((row) => String(row._id));

/** What `fn` answers, and how many posts the database looked at for it. */
async function counted<T>(fn: () => Promise<T>) {
	const { ops, result } = await profileReads(
		fn,
		{ ns: POSTS, op: { $in: ["query", "command"] } },
		(found) => found.length > 0
	);
	expect(ops.length).toBeGreaterThan(0);
	return {
		examined: ops.reduce((n, op) => n + (op.docsExamined ?? 0), 0),
		result,
	};
}

/** A stored order of these posts, as the cursor of its first page. */
async function stored(posts: { _id: ObjectIdT }[]): Promise<string> {
	const id = new ObjectId();
	await FeedRankingModel.create({
		_id: id,
		expiresAt: new Date(Date.now() + DAY),
		filter: null,
		postIds: posts.map((row) => row._id),
		scope: "trending",
	});
	return encodeCursor(0, id);
}

const page = (cursor: string) =>
	listRankedFeed({ cursor, limit: LIMIT, scope: "trending" }, null);

beforeAll(async () => {
	if (mongoose.connection.readyState === 0) {
		await mongoose.connect(url);
	}
	await mongoose.connection.asPromise();
	await Promise.all(
		[FeedRankingModel, FollowModel, PostModel, ProfileModel].map((model) =>
			model.createCollection().then(() => model.syncIndexes())
		)
	);
	await PostModel.collection.insertMany([...recent, ...old, ...seldom]);
	await FollowModel.collection.insertMany([
		{ createdAt: now, followeeId: busy, followerId: new ObjectId(fan.id) },
		{
			createdAt: now,
			followeeId: quiet,
			followerId: new ObjectId(quietFan.id),
		},
	]);
}, 120_000);

afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
}, 60_000);

test(
	"Trending is made from the last week when that holds enough",
	async () => {
		const { examined, result } = await counted(() =>
			rankTrending(undefined, null, now)
		);
		const week = [...recent, ...seldom.slice(0, 10)];
		// All liked once, so the newest comes first.
		week.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
		expect(result.map(String)).toEqual(idsOf(week));
		// More than 1,500 before: every post of 90 days.
		expect(examined).toBeLessThanOrEqual(week.length);
	},
	MEASURE_AGAIN
);

test(
	"For You is made from the last week when that holds enough",
	async () => {
		const { examined, result } = await counted(() =>
			rankForYou(fan, undefined, now)
		);
		expect(result).toHaveLength(RECENT + 10);
		expect(new Set(result.map(String))).toEqual(
			new Set(idsOf([...recent, ...seldom.slice(0, 10)]))
		);
		// The week for who they follow, and once more for everybody.
		expect(examined).toBeLessThanOrEqual(2 * (RECENT + 10));
	},
	MEASURE_AGAIN
);

test("a feed with few posts still looks back three months", async () => {
	const order = await rankTrending(FOLLOWING, quietFan, now);
	expect(order.map(String)).toEqual(idsOf(seldom));
});

test(
	"a page reads its own posts, not the whole order",
	async () => {
		const cursor = await stored(old.slice(0, STORED));
		const { examined, result } = await counted(() => page(cursor));
		expect(result.items.map((item) => item.id)).toEqual(
			idsOf(old.slice(0, LIMIT))
		);
		// The page and the post that says there is a next one; 511 before.
		expect(examined).toBeLessThanOrEqual(LIMIT + 1);
	},
	MEASURE_AGAIN
);

test("pages stay full and in order when posts were removed since", async () => {
	const order = old.slice(STORED, STORED + 100);
	const removed = order.filter((_, i) => i < 45 || i % 7 === 0);
	const cursor = await stored(order);
	await PostModel.collection.updateMany(
		{ _id: { $in: removed.map((row) => row._id) } },
		{ $set: { deleted: 1 } }
	);
	const left = idsOf(order.filter((row) => !removed.includes(row)));
	const seen: string[] = [];
	let next: string | null = cursor;
	while (next) {
		// biome-ignore lint/performance/noAwaitInLoops: each page needs the cursor of the one before
		const read = await page(next);
		seen.push(...read.items.map((item) => item.id));
		next = read.nextCursor;
		if (next) {
			expect(read.items).toHaveLength(LIMIT);
		}
	}
	expect(seen).toEqual(left);
});
