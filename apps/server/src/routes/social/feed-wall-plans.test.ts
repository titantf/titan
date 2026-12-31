// Query-plan guards for a player's wall, GET /feed?author=: a page reads its
// own posts, not everything the player ever posted, and what they wrote in a
// private guestbook still shows to its owner alone.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mongoose, PostModel, ProfileModel } from "@hype/db";
import { Hono } from "hono";

import type { AppEnv } from "../../lib/http";
import { testDatabaseUrl } from "../../testing/db";
import { type ProfiledOp, profileReads } from "../../testing/profiler";

// The server modules connect to DATABASE_URL on import. A profiled suite has
// a database of its own (testing/db.ts).
process.env.DATABASE_URL = testDatabaseUrl("feed_wall_plans");
process.env.JOBS_ENABLED = "false";
const { onError } = await import("../../lib/http");
const { feedListRoutes } = await import("./feed-list");
const { listFeed } = await import("../../services/social/feed");

const { ObjectId } = mongoose.Types;
type ObjectIdT = mongoose.Types.ObjectId;

/** Posts of the busy player: reading them all is far above any bound. */
const ROWS = 600;
const LIMIT = 10;
/** A page and the post that says there is a next one. */
const PAGE_DOCS = LIMIT + 1;
const BUSY_STEAM_ID = "76561198000000451";

const busy = new ObjectId();
const guest = new ObjectId();
const shutOwner = new ObjectId();
const openOwner = new ObjectId();
const start = Date.now() - 30 * 86_400_000;

/** MongoDB may leave a read out of its profile: a miss is measured again. */
const MEASURE_AGAIN = { retry: 2 };

const app = new Hono<AppEnv>();
app.route("/", feedListRoutes);
app.onError(onError);

const post = (i: number, authorId: ObjectIdT, guestbookOfId?: ObjectIdT) => ({
	_id: new ObjectId(),
	authorId,
	commentCount: 0,
	createdAt: new Date(start + i * 1000),
	deleted: 0,
	kind: "user",
	likeCount: 0,
	message: `post ${i}`,
	...(guestbookOfId ? { guestbookOfId } : {}),
});

const busyPosts = Array.from({ length: ROWS }, (_, i) => post(i, busy));
/** Every third one in the private guestbook, every third in the open one. */
const guestPosts = Array.from({ length: 3 * LIMIT }, (_, i) =>
	post(i, guest, [undefined, shutOwner, openOwner][i % 3])
);

const newestFirst = (posts: { _id: ObjectIdT }[]) =>
	posts.map((row) => String(row._id)).reverse();

/** Every page of the guest's wall, as `reader` sees it. */
async function wallOf(reader: ObjectIdT | null): Promise<string[]> {
	const viewer = reader && { id: String(reader), name: "R", role: "user" };
	const seen: string[] = [];
	let cursor: string | undefined;
	do {
		// biome-ignore lint/performance/noAwaitInLoops: each page needs the cursor of the one before
		const page = await listFeed(
			{ authorId: String(guest), cursor, limit: LIMIT },
			viewer
		);
		seen.push(...page.items.map((item) => item.id));
		cursor = page.nextCursor ?? undefined;
	} while (cursor);
	return seen;
}

const on = (ops: ProfiledOp[], collection: string) =>
	ops.filter((op) => String(op.ns).endsWith(`.${collection}`));

beforeAll(async () => {
	await mongoose.connection.asPromise();
	await Promise.all(
		[PostModel, ProfileModel].map((model) =>
			model.createCollection().then(() => model.syncIndexes())
		)
	);
	await ProfileModel.collection.insertMany([
		{ name: "Busy", steamId: BUSY_STEAM_ID, userId: busy },
		{ name: "Guest", steamId: "76561198000000452", userId: guest },
		{
			name: "Shut",
			settings: { privateProfile: true },
			steamId: "76561198000000453",
			userId: shutOwner,
		},
		{ name: "Open", steamId: "76561198000000454", userId: openOwner },
	]);
	await PostModel.collection.insertMany([...busyPosts, ...guestPosts]);
}, 120_000);

afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
}, 60_000);

test(
	"a page of a wall reads its own posts, not all of the player's",
	async () => {
		const { ops, result } = await profileReads(
			async () => {
				const res = await app.request(
					`/feed?author=${BUSY_STEAM_ID}&limit=${LIMIT}`
				);
				expect(res.status).toBe(200);
				return (await res.json()) as { items: { id: string }[] };
			},
			{ op: { $in: ["query", "command"] } },
			(found) => on(found, "social_posts").length > 0
		);
		expect(result.items.map((item) => item.id)).toEqual(
			newestFirst(busyPosts).slice(0, LIMIT)
		);
		const posts = on(ops, "social_posts");
		expect(posts.length).toBeGreaterThan(0);
		// The guestbooks alone took all 600 before.
		const examined = posts.reduce((n, op) => n + (op.docsExamined ?? 0), 0);
		expect(examined).toBeLessThanOrEqual(PAGE_DOCS);
	},
	MEASURE_AGAIN
);

test("a post in a private guestbook is on the wall for its owner alone", async () => {
	const open = guestPosts.filter((row) => row.guestbookOfId !== shutOwner);
	expect(await wallOf(null)).toEqual(newestFirst(open));
	expect(await wallOf(openOwner)).toEqual(newestFirst(open));
	expect(await wallOf(shutOwner)).toEqual(newestFirst(guestPosts));
});
