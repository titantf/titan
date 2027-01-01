// News bots end to end on the test database, with a local feed server: a
// staff member adds a feed, the job posts what is new (caps, dedupe, stale
// items, backoff), players filter and mute, staff change, pause and delete.
//   cd apps/server && bun test src/services/social/news/news.test.ts
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import http from "node:http";
import type { AddressInfo } from "node:net";

import { type FeedDraft, feedPatchSchema } from "@hype/contracts/news";
import {
	NEWS_FAILING_AFTER,
	NEWS_FETCH_CAP,
	NEWS_MUTE_MAX,
} from "@hype/contracts/news-limits";
import {
	mongoose,
	NewsBotModel,
	NewsFeedLogModel,
	NewsFeedModel,
	NewsPrefsModel,
	PostModel,
	ProfileModel,
	ServerLogModel,
	UserModel,
} from "@hype/db";

import {
	resetTestDatabase,
	SERVER_TEST_DB_URL,
	SERVER_TEST_SCOPE,
	testDatabaseName,
} from "../../../testing/db";
import { listFeed } from "../feed";
import { setPostLike } from "../post-reactions";
import {
	createFeed,
	deleteFeed,
	listFeeds,
	setFeedPaused,
	updateFeed,
} from "./admin-feeds";
import { testFeed } from "./admin-test";
import type { FetchDeps } from "./fetch";
import { setBotMuted, setHideAllNews } from "./prefs";
import { getBotProfile } from "./profile";
import { runDueChecks } from "./run-checks";

const ADDED_FEED_LOG_RE = /added news feed "TF2 Blog"/;

const HOUR = 3_600_000;
const deps: FetchDeps = {
	checkUrl: () => undefined,
	isAllowedAddress: (ip) => ip === "127.0.0.1",
	resolve: async () => [{ address: "127.0.0.1", family: 4 }],
};

interface Item {
	guid: string;
	link: string;
	pub: Date;
	title: string;
}
const feeds: Record<string, Item[]> = { "/a": [], "/b": [] };
let failing = false;
let server: http.Server;
let base = "";

const rssOf = (items: Item[]) =>
	`<rss version="2.0"><channel><title>Feed</title><link>https://site.example/</link><description>About the feed</description>${items
		.map(
			(i) =>
				`<item><title>${i.title}</title><link>${i.link}</link><guid>${i.guid}</guid><pubDate>${i.pub.toUTCString()}</pubDate><description>&lt;p&gt;Text of ${i.title}&lt;/p&gt;</description></item>`
		)
		.join("")}</channel></rss>`;

const add = (path: string, n: number, pub: Date, extra: Partial<Item> = {}) =>
	feeds[path]?.unshift({
		guid: `${path}-${n}`,
		link: `https://site.example${path}/${n}`,
		pub,
		title: `Story ${n}`,
		...extra,
	});

const actor = {
	id: new mongoose.Types.ObjectId(),
	name: "Staff One",
	steamId: "76561198000000001",
};
let player: { id: string; name: string; role: string; steamId: string };
let t0 = new Date();

async function runAt(at: Date) {
	return await runDueChecks({ deps, now: at, random: () => 0 });
}

beforeAll(async () => {
	if (mongoose.connection.readyState !== 1) {
		await mongoose.connect(SERVER_TEST_DB_URL);
	}
	if (mongoose.connection.name !== testDatabaseName(SERVER_TEST_SCOPE)) {
		throw new Error(`Refusing to run against ${mongoose.connection.name}`);
	}
	await resetTestDatabase();
	server = http.createServer((req, res) => {
		const items = feeds[req.url ?? ""];
		if (failing || !items) {
			res.writeHead(500);
			res.end();
			return;
		}
		res.writeHead(200, { "content-type": "application/rss+xml" });
		res.end(rssOf(items));
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	base = `http://feeds.test:${(server.address() as AddressInfo).port}`;
	const user = await UserModel.create({
		email: "p@steam.invalid",
		name: "Player",
		steamId: "76561198000000099",
	});
	await ProfileModel.collection.insertOne({
		activityStreak: 0,
		gems: 0,
		name: "Player",
		steamId: "76561198000000099",
		userId: user._id,
	});
	player = {
		id: String(user._id),
		name: "Player",
		role: "user",
		steamId: "76561198000000099",
	};
	t0 = new Date();
	for (let n = 1; n <= 4; n += 1) {
		add("/a", n, new Date(t0.getTime() - (10 - n) * HOUR));
	}
}, 60_000);

afterAll(async () => {
	server.closeAllConnections();
	server.close();
	await mongoose.disconnect();
});

const draft = (name: string, path: string, extra = {}) => ({
	dailyCap: 6,
	intervalMinutes: 30,
	name,
	picture: null,
	url: `${base}${path}`,
	...extra,
});

describe("adding a feed", () => {
	test("posts nothing old, writes both audit logs", async () => {
		const feed = await createFeed(actor, draft("TF2 Blog", "/a"), { deps });
		expect(feed.bot.slug).toBe("tf2-blog");
		expect(feed.lastFetchedAt).not.toBeNull();
		expect(await PostModel.countDocuments({ kind: "news" })).toBe(0);
		expect(await NewsFeedLogModel.countDocuments({ action: "create" })).toBe(1);
		expect(
			await ServerLogModel.countDocuments({
				message: ADDED_FEED_LOG_RE,
			})
		).toBe(1);
		expect((await NewsBotModel.findById(feed.bot.id).lean())?.about).toBe(
			"About the feed"
		);
		// Nothing new: the first check posts nothing.
		const run = await runAt(new Date(t0.getTime() + HOUR));
		expect(run).toMatchObject({ checked: 1, posted: 0 });
	});

	test("refuses a second feed with the same address or name", async () => {
		const same = createFeed(actor, draft("Other", "/a/"), { deps });
		await expect(same).rejects.toMatchObject({ code: "DUPLICATE_FEED" });
		const name = createFeed(actor, draft("tf2 blog", "/b"), { deps });
		await expect(name).rejects.toMatchObject({ code: "DUPLICATE_NAME" });
	});

	test("refuses an address that does not answer with a feed", async () => {
		const bad = createFeed(actor, draft("Broken", "/nowhere"), { deps });
		await expect(bad).rejects.toMatchObject({ code: "HTTP_ERROR" });
		const outside = createFeed(actor, {
			...draft("Inside", "/b"),
			url: "http://127.0.0.1/feed",
		});
		await expect(outside).rejects.toMatchObject({ code: "BAD_ADDRESS" });
	});
});

describe("the scheduled check", () => {
	test("posts new items once, newest on top, at most NEWS_FETCH_CAP a check", async () => {
		const at = new Date(t0.getTime() + 2 * HOUR);
		for (let n = 5; n <= 9; n += 1) {
			add("/a", n, new Date(t0.getTime() + n * 60_000));
		}
		const run = await runAt(at);
		expect(run).toMatchObject({
			posted: NEWS_FETCH_CAP,
			skipped: 5 - NEWS_FETCH_CAP,
		});
		const posts = await PostModel.find({ kind: "news" })
			.sort({ createdAt: -1, _id: -1 })
			.lean();
		expect(posts.map((p) => (p.payload as { title: string }).title)).toEqual([
			"Story 9",
			"Story 8",
			"Story 7",
		]);
		expect(posts.every((p) => !p.authorId && p.botId)).toBe(true);
		// The skipped items are never queued: the next check posts nothing.
		expect((await runAt(new Date(at.getTime() + HOUR))).posted).toBe(0);
	});

	test("an item with a new id but a known link is not posted again", async () => {
		add("/a", 9, new Date(), { guid: "changed-guid" });
		expect((await runAt(new Date(t0.getTime() + 4 * HOUR))).posted).toBe(0);
	});

	test("stale items are skipped", async () => {
		add("/a", 30, new Date(t0.getTime() - 30 * 24 * HOUR));
		expect((await runAt(new Date(t0.getTime() + 5 * HOUR))).posted).toBe(0);
	});

	test("a failing source backs off and reports once it is failing", async () => {
		failing = true;
		let at = t0.getTime() + 6 * HOUR;
		let reported: string[] = [];
		for (let i = 1; i <= NEWS_FAILING_AFTER; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: checks happen one after the other
			const run = await runAt(new Date(at));
			expect(run.failed).toBe(1);
			reported = run.startedFailing;
			const feed = await NewsFeedModel.findOne().lean();
			expect(feed?.failures).toBe(i);
			expect(feed?.lastError).toBe("The source answered 500.");
			at = (feed?.nextFetchAt?.getTime() ?? at) + 1;
		}
		expect(reported).toEqual(["TF2 Blog"]);
		failing = false;
		expect((await runAt(new Date(at))).failed).toBe(0);
		expect((await NewsFeedModel.findOne().lean())?.failures).toBe(0);
	});
});

describe("players", () => {
	const page = async (scope: "all" | "news" | "users") =>
		(await listFeed({ limit: 50, scope }, player)).items;

	test("scopes, hide all and mute decide which posts leave the server", async () => {
		await PostModel.create({
			authorId: new mongoose.Types.ObjectId(player.id),
			kind: "user",
			message: "hello",
		});
		expect((await page("news")).every((p) => p.news)).toBe(true);
		expect((await page("news")).length).toBe(NEWS_FETCH_CAP);
		expect((await page("users")).some((p) => p.news)).toBe(false);
		expect((await page("all")).length).toBe(NEWS_FETCH_CAP + 1);

		const botId = String((await NewsBotModel.findOne().lean())?._id);
		await setBotMuted(player.id, botId, true);
		expect(await page("news")).toHaveLength(0);
		expect((await page("all")).some((p) => p.news)).toBe(false);
		await setBotMuted(player.id, botId, false);
		await setHideAllNews(player.id, true);
		expect(await page("news")).toHaveLength(0);
		expect((await page("all")).some((p) => p.news)).toBe(false);
		await setHideAllNews(player.id, false);
		expect((await page("all")).length).toBe(NEWS_FETCH_CAP + 1);
	});

	test("a news post carries its item as plain text and cannot be reported or edited", async () => {
		const [post] = await page("news");
		expect(post?.news?.title).toBe("Story 9");
		expect(post?.news?.excerpt).toBe("Text of Story 9");
		expect(post?.news?.bot.slug).toBe("tf2-blog");
		expect(post?.author).toBeNull();
		expect(post?.canReport).toBe(false);
		expect(post?.canEdit).toBe(false);
	});

	test("liking a news post pays no daily task", async () => {
		const [post] = await page("news");
		const like = await setPostLike(player, post?.id ?? "", true);
		expect(like).toMatchObject({ likeCount: 1, liked: true, reward: null });
	});

	test("muting is capped and needs a real bot", async () => {
		const unknown = setBotMuted(
			player.id,
			String(new mongoose.Types.ObjectId()),
			true
		);
		await expect(unknown).rejects.toMatchObject({ status: 404 });
		const full = Array.from(
			{ length: NEWS_MUTE_MAX },
			() => new mongoose.Types.ObjectId()
		);
		await NewsPrefsModel.updateOne(
			{ userId: player.id },
			{ $set: { mutedBotIds: full } },
			{ upsert: true }
		);
		const botId = String((await NewsBotModel.findOne().lean())?._id);
		await expect(setBotMuted(player.id, botId, true)).rejects.toMatchObject({
			code: "MUTE_LIMIT",
		});
		await NewsPrefsModel.deleteMany({});
	});

	test("the bot profile", async () => {
		const profile = await getBotProfile("tf2-blog", player);
		expect(profile).toMatchObject({
			canManage: false,
			dailyCap: 6,
			muted: false,
			postCount: NEWS_FETCH_CAP,
			status: "active",
		});
		expect(profile.latest).toHaveLength(NEWS_FETCH_CAP);
		await expect(getBotProfile("nope", null)).rejects.toMatchObject({
			status: 404,
		});
		await expect(getBotProfile("../x", null)).rejects.toMatchObject({
			status: 404,
		});
	});
});

describe("staff changes", () => {
	test("test fetch: nothing saved, seen items flagged, logged", async () => {
		const result = await testFeed(actor, `${base}/a`, deps);
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.items.find((i) => i.title === "Story 9")?.seen).toBe(true);
		}
		const failed = await testFeed(actor, "https://10.0.0.1/feed");
		expect(failed).toMatchObject({ code: "PRIVATE_ADDRESS", ok: false });
		expect(await NewsFeedLogModel.countDocuments({ action: "test" })).toBe(2);
	});

	test("change, pause and resume", async () => {
		const [feed] = (await listFeeds()).feeds;
		const id = feed?.id ?? "";
		const changed = await updateFeed(
			actor,
			id,
			draft("TF2 News", "/a", { dailyCap: 2 }),
			{ deps }
		);
		expect(changed).toMatchObject({
			bot: { name: "TF2 News", slug: "tf2-blog" },
			dailyCap: 2,
		});
		const line = await NewsFeedLogModel.findOne({ action: "update" }).lean();
		expect(line?.detail).toBe(
			'Name "TF2 Blog" to "TF2 News". Daily cap 6 to 2.'
		);
		expect((await setFeedPaused(actor, id, true)).paused).toBe(true);
		expect((await runAt(new Date(t0.getTime() + 100 * HOUR))).checked).toBe(0);
		expect((await setFeedPaused(actor, id, false)).paused).toBe(false);
		expect((await getBotProfile("tf2-blog", null)).status).toBe("active");
	});

	test("an edit keeps the settings it does not name", async () => {
		const [feed] = (await listFeeds()).feeds;
		const id = feed?.id ?? "";
		await updateFeed(actor, id, { intervalMinutes: 60 }, { deps });
		// The form of another admin, opened before that, sends only the new name.
		const patch = feedPatchSchema.parse({ name: "TF2 Updates" });
		expect(patch).toEqual({ name: "TF2 Updates" });
		const sent = patch as Partial<FeedDraft>;
		const renamed = await updateFeed(actor, id, sent, { deps });
		expect(renamed).toMatchObject({
			bot: { name: "TF2 Updates" },
			dailyCap: 2,
			intervalMinutes: 60,
		});
		expect(feedPatchSchema.parse({ paused: true })).toEqual({ paused: true });
		const back = { intervalMinutes: 30, name: "TF2 News" };
		await updateFeed(actor, id, back, { deps });
	});

	test("a new address is primed: its old items are not posted", async () => {
		add("/b", 1, new Date());
		const [feed] = (await listFeeds()).feeds;
		await updateFeed(
			actor,
			feed?.id ?? "",
			draft("TF2 News", "/b", { dailyCap: 2 }),
			{ deps }
		);
		expect((await runAt(new Date(Date.now() + 2 * HOUR))).posted).toBe(0);
	});

	test("delete keeps the posts (bot ended), or removes them", async () => {
		const [feed] = (await listFeeds()).feeds;
		await deleteFeed(actor, feed?.id ?? "", false);
		const profile = await getBotProfile("tf2-blog", null);
		expect(profile).toMatchObject({
			dailyCap: 0,
			postCount: NEWS_FETCH_CAP,
			status: "ended",
		});
		const again = await createFeed(actor, draft("TF2 Blog", "/a"), { deps });
		expect(again.bot.slug).toBe("tf2-blog-2");
		add("/a", 50, new Date(Date.now() + HOUR));
		expect((await runAt(new Date(Date.now() + 3 * HOUR))).posted).toBe(1);
		const removed = await deleteFeed(actor, again.id, true);
		expect(removed.removedPosts).toBe(1);
		expect(
			await PostModel.countDocuments({ botId: again.bot.id, deleted: 2 })
		).toBe(1);
		expect(await NewsFeedLogModel.countDocuments({ action: "delete" })).toBe(2);
	});
});
