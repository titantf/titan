// Social package business logic tests. Run against the local replica set:
//   cd apps/server && bun test src/services/social
// Services are free of lib/http and the server env, so they import statically.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import {
	ActivityModel,
	BlogPostModel,
	BlogViewModel,
	CommentLikeModel,
	CommentModel,
	LedgerEntryModel,
	mongoose,
	NotificationModel,
	PostLikeModel,
	PostModel,
	PostSubscriptionModel,
	ProfileCommentModel,
	ProfileModel,
	ServerConnectModel,
	ServerDisconnectModel,
	ServerPlaytimeModel,
	UserModel,
} from "@hype/db";
import {
	resetTestDatabase,
	SERVER_TEST_DB_URL,
	SERVER_TEST_SCOPE,
	testDatabaseName,
} from "../../testing/db";
import { calculateLevel } from "../core/level";
import { mapActivity, syncActivityPosts } from "./activity-bridge";
import { ACTIVITY_WEIGHTS, activityScore } from "./activity-score";
import { badgeFor } from "./authors";
import { createBlog, getBlog, recordBlogView } from "./blog";
import { addComment, setCommentLike } from "./comments";
import { estimateReadingTime } from "./content-common";
import { claimDaily, nextStreak } from "./daily";
import { rewardTemperatureOfLove } from "./love";
import { extractMentions } from "./notify";
import { createPost, deletePost, setPostLike } from "./posts";
import { bucketOf, listSessions, profileAnalysis } from "./profile-analysis";
import { presenceOf, resolveProfile } from "./profiles";
import {
	describeSystemPost,
	ordinal,
	parseLegacyPostPayload,
} from "./system-posts";
import { addWallComment, deleteWallComment, listWallComments } from "./wall";

const TEST_DB = SERVER_TEST_DB_URL;

let seq = 0;
async function makeUser(name: string, extra: Record<string, unknown> = {}) {
	seq += 1;
	const steamId = `7656119${String(9_000_000_000 + seq).padStart(10, "0")}`;
	const user = await UserModel.create({
		email: `${steamId}@steam.invalid`,
		name,
		steamId,
	});
	await ProfileModel.collection.insertOne({
		activityStreak: 0,
		gems: 0,
		name,
		steamId,
		userId: user._id,
		...extra,
	});
	return { id: String(user._id), name, role: "user", steamId };
}

const gemsOf = async (id: string) =>
	(await ProfileModel.findOne({ userId: id }).lean())?.gems ?? 0;

/** Models this suite writes to (cleared instead of dropping the database, which races autoIndex builds). */
const touched = () => [
	UserModel,
	ProfileModel,
	PostModel,
	PostLikeModel,
	PostSubscriptionModel,
	CommentModel,
	CommentLikeModel,
	NotificationModel,
	LedgerEntryModel,
	ActivityModel,
	BlogPostModel,
	BlogViewModel,
	ProfileCommentModel,
	ServerConnectModel,
	ServerDisconnectModel,
	ServerPlaytimeModel,
];

beforeAll(async () => {
	if (mongoose.connection.readyState !== 1) {
		await mongoose.connect(TEST_DB);
	}
	// Safety: never touch anything but the throwaway test database.
	if (mongoose.connection.name !== testDatabaseName(SERVER_TEST_SCOPE)) {
		throw new Error(`Refusing to run against ${mongoose.connection.name}`);
	}
	// Fresh database: indexes left by an older schema (e.g. a changed partial
	// filter) would make `createIndexes` fail with IndexKeySpecsConflict.
	await resetTestDatabase();
	await Promise.all(touched().map((m) => m.createIndexes()));
}, 60_000);

afterAll(async () => {
	if (mongoose.connection.name === testDatabaseName(SERVER_TEST_SCOPE)) {
		await Promise.all(touched().map((m) => m.collection.deleteMany({})));
	}
	await mongoose.disconnect();
});

beforeEach(async () => {
	await Promise.all([
		PostModel.deleteMany({}),
		PostLikeModel.deleteMany({}),
		NotificationModel.deleteMany({}),
		CommentModel.deleteMany({}),
		ActivityModel.deleteMany({}),
	]);
});

describe("pure rules", () => {
	test("CalculateLevel", () => {
		expect(calculateLevel(0)).toBe(1);
		expect(calculateLevel(999)).toBe(1);
		expect(calculateLevel(5000)).toBe(5);
		expect(calculateLevel(25_000)).toBe(25);
		expect(calculateLevel(44_999)).toBe(25);
		expect(calculateLevel(45_000)).toBe(26);
	});

	test("activity streak wraps 7 → 1", () => {
		expect(nextStreak(0)).toBe(1);
		expect(nextStreak(6)).toBe(7);
		expect(nextStreak(7)).toBe(1);
	});

	test("legacy payload parsing + descriptions", () => {
		const winner = parseLegacyPostPayload(
			"lottery_winner",
			"0////12.5////42////7"
		);
		expect(winner).toEqual({
			lotteryId: "42",
			sumCents: 1250,
			ticket: 7,
		});
		const d = describeSystemPost("lottery_winner", winner, { postId: "a" });
		expect(d?.title).toBe("Nobody has won Lottery 42 that is worth $12.5!");
		expect(
			describeSystemPost(
				"safe_status",
				parseLegacyPostPayload("safe_status", "3////100////25"),
				{ postId: "a" }
			)?.title
		).toBe("The 3rd safe currently has $100");
		expect(ordinal(11)).toBe("11th");
		expect(ordinal(22)).toBe("22nd");
	});

	test("mentions use the legacy regex and are bounded", () => {
		expect(extractMentions("hi @Bob and @bob, mail a@b.c @123")).toEqual([
			"bob",
			"123",
		]);
	});

	test("activity score weights", () => {
		const zero = Object.fromEntries(
			Object.keys(ACTIVITY_WEIGHTS).map((k) => [k, 0])
		) as Parameters<typeof activityScore>[0];
		expect(
			activityScore({ ...zero, comments: 3, postLikes: 1, posts: 2 })
		).toBe(28);
	});

	test("presence", () => {
		expect(presenceOf({ status: "SG - Titan #1" }).state).toBe("playing");
		expect(presenceOf({ lastSeenWebAt: new Date(), status: "Web" }).state).toBe(
			"online"
		);
		expect(presenceOf({ status: "1600000000" }).state).toBe("offline");
	});

	test("reading time", () => {
		expect(estimateReadingTime("word ".repeat(450))).toBe("2m");
		expect(estimateReadingTime("word ".repeat(100))).toBe("30 sec");
	});
});

describe("daily rewards", () => {
	test("concurrent like claims pay exactly once", async () => {
		const u = await makeUser("liker");
		const results = await Promise.allSettled(
			Array.from({ length: 10 }, () => claimDaily(u.id, "like"))
		);
		const paid = results.filter(
			(r) => r.status === "fulfilled" && r.value !== null
		);
		expect(paid.length).toBe(1);
		expect(await gemsOf(u.id)).toBe(1);
		expect(await claimDaily(u.id, "like")).toBeNull();
	});

	test("post streak: gems = streak before increment * 10", async () => {
		const u = await makeUser("poster", { activityStreak: 3 });
		const reward = await claimDaily(u.id, "post");
		expect(reward).toEqual({ gems: 30, streak: 4, task: "post" });
		expect(await gemsOf(u.id)).toBe(30);
		const later = new Date(Date.now() + 86_400_001);
		const again = await claimDaily(u.id, "post", { now: later });
		expect(again?.gems).toBe(40);
	});
});

describe("feed", () => {
	test("createPost rewards the daily post and rejects duplicates", async () => {
		const u = await makeUser("author", { activityStreak: 1 });
		const first = await createPost(u, "hello world");
		expect(first.reward?.gems).toBe(10);
		await expect(createPost(u, "hello world")).rejects.toMatchObject({
			code: "DUPLICATE_POST",
		});
		const second = await createPost(u, "another one");
		expect(second.reward).toBeNull();
	});

	test("parallel likes from one user count once; unlike decrements", async () => {
		const author = await makeUser("a");
		const fan = await makeUser("fan");
		const { postId } = await createPost(author, "like me");
		const results = await Promise.allSettled(
			Array.from({ length: 8 }, () => setPostLike(fan, postId, true))
		);
		expect(results.every((r) => r.status === "fulfilled")).toBe(true);
		const post = await PostModel.findById(postId).lean();
		expect(post?.likeCount).toBe(1);
		expect(await PostLikeModel.countDocuments({ postId })).toBe(1);
		expect(
			await NotificationModel.countDocuments({ type: "social.like" })
		).toBe(1);
		const off = await setPostLike(fan, postId, false);
		expect(off.likeCount).toBe(0);
		// like → unlike → like does not re-notify (anti spam)
		await setPostLike(fan, postId, true);
		expect(
			await NotificationModel.countDocuments({ type: "social.like" })
		).toBe(1);
	});

	test("comments: counter, subscriber notification, delete permissions", async () => {
		const author = await makeUser("op");
		const other = await makeUser("replier");
		const stranger = await makeUser("stranger");
		const { postId } = await createPost(author, "discuss");
		const { comment, reward } = await addComment(other, postId, "nice @op");
		expect(reward?.gems).toBe(3);
		expect((await PostModel.findById(postId).lean())?.commentCount).toBe(1);
		expect(
			await NotificationModel.countDocuments({
				recipientId: author.id,
				type: "social.comment",
			})
		).toBe(1);
		expect(comment.canDelete).toBe(true);
		await expect(deletePost(stranger, postId)).rejects.toMatchObject({
			status: 403,
		});
		expect(await deletePost(author, postId)).toBe(1);
	});
});

describe("temperature of love job", () => {
	test("pays 5 gems per like once, idempotent on re-run", async () => {
		const author = await makeUser("loved");
		const fans = await Promise.all([makeUser("f1"), makeUser("f2")]);
		const { postId } = await createPost(author, "love");
		const before = await gemsOf(author.id);
		for (const fan of fans) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential setup
			await setPostLike(fan, postId, true);
		}
		const [a, b] = await Promise.all([
			rewardTemperatureOfLove(),
			rewardTemperatureOfLove(),
		]);
		expect(a.gems + b.gems).toBe(10);
		const again = await rewardTemperatureOfLove();
		expect(again.gems).toBe(0);
		expect(await gemsOf(author.id)).toBe(before + 10);
	});
});

describe("authors", () => {
	test("badge uses the highest of a multi-role string", () => {
		expect(badgeFor("admin,mod", false)?.kind).toBe("admin");
		expect(badgeFor("user", true)?.kind).toBe("plus");
		expect(badgeFor(undefined, false)).toBeNull();
		expect(calculateLevel(Number.NaN)).toBe(1);
	});

	test("resolveProfile accepts the user id fallback", async () => {
		const u = await makeUser("resolver");
		expect((await resolveProfile(u.id))?.steamId).toBe(u.steamId);
		expect((await resolveProfile(u.steamId))?.steamId).toBe(u.steamId);
	});
});

describe("comment likes", () => {
	test("parallel comment likes count once and stay idempotent", async () => {
		const author = await makeUser("c-op");
		const fan = await makeUser("c-fan");
		const { postId } = await createPost(author, "comment like target");
		const { comment } = await addComment(author, postId, "like this comment");
		const results = await Promise.all(
			Array.from({ length: 6 }, () => setCommentLike(fan, comment.id, true))
		);
		expect(results.every((r) => r.likeCount === 1)).toBe(true);
		expect((await setCommentLike(fan, comment.id, false)).likeCount).toBe(0);
		expect((await setCommentLike(fan, comment.id, false)).likeCount).toBe(0);
	});
});

describe("profile wall", () => {
	test("add, list (cursor) and delete permissions", async () => {
		const owner = await makeUser("wall-owner");
		const guest = await makeUser("wall-guest");
		const stranger = await makeUser("wall-stranger");
		const first = await addWallComment(guest, owner.steamId, "hello wall");
		await addWallComment(guest, owner.steamId, "second");
		const page = await listWallComments(owner.steamId, null, undefined, 1);
		expect(page.items.length).toBe(1);
		expect(page.nextCursor).not.toBeNull();
		const rest = await listWallComments(
			owner.steamId,
			null,
			page.nextCursor ?? undefined,
			10
		);
		expect(rest.items.length).toBe(1);
		await expect(deleteWallComment(stranger, first.id)).rejects.toMatchObject({
			status: 403,
		});
		await deleteWallComment(owner, first.id);
		await expect(deleteWallComment(owner, first.id)).rejects.toMatchObject({
			status: 404,
		});
		await expect(
			addWallComment(guest, owner.steamId, "   ")
		).rejects.toMatchObject({ code: "EMPTY" });
	});
});

describe("blog views", () => {
	test("detail reads are pure; POST view counts once per reader", async () => {
		const editor = await makeUser("editor", {});
		const reader = await makeUser("reader");
		const id = await createBlog(editor, {
			banner: "",
			content: "# News",
			pinned: false,
			title: "News",
			visible: true,
		});
		await getBlog(id, reader, false);
		await getBlog(id, reader, false);
		expect((await getBlog(id, null, false)).viewCount).toBe(0);
		const counts = await Promise.all(
			Array.from({ length: 5 }, () => recordBlogView(id, reader))
		);
		expect(Math.max(...counts)).toBe(1);
		expect(await recordBlogView(id, null)).toBe(1);
		expect(await recordBlogView(id, editor)).toBe(2);
		// The publish created exactly one feed announcement.
		expect(await PostModel.countDocuments({ kind: "blog", refId: id })).toBe(1);
	});
});

describe("activity bridge", () => {
	test("maps casino / lfg / plus activities to system posts", () => {
		const base = { _id: new mongoose.Types.ObjectId(), createdAt: new Date() };
		const safe = mapActivity(
			{
				...base,
				actorId: new mongoose.Types.ObjectId(),
				payload: { number: 3, pot: 12_500 },
				type: "casino.safe.unlocked",
			},
			{ name: "Winner", steamId: "76561198000000001" }
		);
		expect(safe?.kind).toBe("safe_unlocked");
		const title = describeSystemPost(safe?.kind ?? "user", safe?.payload, {
			postId: "abcd",
		})?.title;
		expect(title).toBe("The 3rd safe was unlocked by Winner");
		const plus = mapActivity(
			{
				...base,
				payload: { amountCents: 500, currency: "usd", months: 1 },
				type: "plus.purchase",
			},
			null
		);
		expect(
			describeSystemPost("plus_donation", plus?.payload, {
				actorName: "Alice",
				postId: "a",
			})?.title
		).toBe("Alice has donated USD 5.00");
		expect(mapActivity({ ...base, type: "coinflip.won" }, null)).toBeNull();
	});

	test("mirrors each public activity exactly once, even when runs overlap", async () => {
		const actor = await makeUser("bridge-actor");
		await ActivityModel.create([
			{
				actorId: actor.id,
				payload: { description: "", players: 4, title: "Mvm" },
				refId: "p1",
				type: "lfg.party",
			},
			{ payload: { number: 9 }, type: "casino.safe.spawned" },
			{
				actorId: actor.id,
				payload: { number: 2, pot: 900, ticket: 5 },
				type: "casino.lottery.drawn",
			},
			{
				payload: { log: "x" },
				type: "admin.titanium.grant",
				visibility: "private",
			},
			{ payload: {}, type: "coinflip.won" },
		]);
		const runs = await Promise.all([
			syncActivityPosts(),
			syncActivityPosts(),
			syncActivityPosts(),
		]);
		expect(runs.reduce((n, r) => n + r.created, 0)).toBe(3);
		expect(await PostModel.countDocuments({ refType: "Activity" })).toBe(3);
		expect((await syncActivityPosts()).created).toBe(0);
		const lfg = await PostModel.findOne({ kind: "lfg" }).lean();
		expect(String(lfg?.authorId)).toBe(actor.id);
		const lottery = await PostModel.findOne({ kind: "lottery_winner" }).lean();
		expect(lottery?.authorId).toBeUndefined();
		expect(
			describeSystemPost("lottery_winner", lottery?.payload, { postId: "a" })
				?.title
		).toBe("bridge-actor has won $9 from Lottery #2");
	});
});

describe("profile analysis", () => {
	test("buckets connects and playtime; sessions are cursor-paged", async () => {
		const steamId = "76561198000004242";
		const now = new Date("2026-10-21T12:30:00Z"); // Wednesday
		await ServerConnectModel.create([
			{
				createdAt: new Date("2026-10-21T10:05:00Z"),
				ip: "1.1.1.1:27015",
				server: "A",
				steamId,
			},
			{
				createdAt: new Date("2026-10-21T10:45:00Z"),
				ip: "1.1.1.1:27015",
				server: "A",
				steamId,
			},
			{
				createdAt: new Date("2026-10-19T08:00:00Z"),
				ip: "2.2.2.2:27015",
				server: "B",
				steamId,
			},
		]);
		await ServerDisconnectModel.create([
			{
				createdAt: new Date("2026-10-21T11:00:00Z"),
				ip: "1.1.1.1:27015",
				sessionTime: 3600,
				steamId,
			},
			{
				createdAt: new Date("2026-10-19T09:00:00Z"),
				ip: "2.2.2.2:27015",
				sessionTime: 600,
				steamId,
			},
		]);
		await ServerPlaytimeModel.create({
			blu: 10,
			red: 20,
			spectator: 5,
			steamId,
			total: 35,
		});
		const day = await profileAnalysis(steamId, "day", now);
		expect(day.buckets.length).toBe(24);
		expect(day.buckets.find((b) => b.label === "10:00")?.sessions).toBe(2);
		expect(day.buckets.find((b) => b.label === "11:00")?.seconds).toBe(3600);
		const all = await profileAnalysis(steamId, "all", now);
		expect(all.buckets.map((b) => b.label)[0]).toBe("Monday");
		expect(all.buckets.find((b) => b.label === "Monday")?.sessions).toBe(1);
		expect(all.buckets.find((b) => b.label === "Wednesday")?.sessions).toBe(2);
		expect(all.servers[0]).toMatchObject({
			ip: "1.1.1.1:27015",
			seconds: 3600,
			sessions: 2,
		});
		expect(all.playtime?.total).toBe(35);
		const week = await profileAnalysis(steamId, "week", now);
		expect(week.buckets.at(-1)?.label).toBe("2026-10-21");
		expect(bucketOf("all", new Date("2026-10-25T00:00:00Z"))).toBe("Sunday");
		const first = await listSessions(steamId, undefined, 1);
		expect(first.items[0]?.seconds).toBe(3600);
		const next = await listSessions(steamId, first.nextCursor ?? undefined, 5);
		expect(next.items.map((i) => i.seconds)).toEqual([600]);
		expect(next.nextCursor).toBeNull();
	});
});
