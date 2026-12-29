// Feeds posting as the titan.tf bot (#1339): where each feed goes, the bot's
// request, and the announcement-channel publish. Nothing reaches Discord:
// every request is a fake.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { DiscordFeedPostModel, mongoose } from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { postExchangeAlert } from "../commerce/exchange-alert";
import { botMessage, botToken, DISCORD_API } from "./bot";
import { cardMessage } from "./card";
import { postToFeed, retryPosts } from "./post";
import { type FeedTarget, feedChannels, feedTarget } from "./webhooks";

const WEBHOOK = "https://discord.com/api/webhooks/1/test";
const OTHER_WEBHOOK = "https://discord.com/api/webhooks/2/other";
const CHANNEL = "123456789012345678";
const EVENTS_CHANNEL = "223456789012345678";
const CHANNEL_A = "323456789012345678";
const MINUTE = 60_000;
/** Of today: the database drops a feed post 90 days after it was made. */
const NOW = new Date(Math.floor(Date.now() / MINUTE) * MINUTE);
const after = (ms: number) => new Date(NOW.getTime() + ms);

const card = () => cardMessage({ title: "Hello", url: "/events" });
const rowOf = (key: string) => DiscordFeedPostModel.findOne({ key }).lean();

interface Call {
	body: Record<string, unknown> | null;
	headers: Headers;
	method: string;
	url: string;
}

/**
 * Discord as the bot sees it: posts answer with `answers` in turn, then a
 * message; a channel lookup answers with `channelType`.
 */
function discord(channelType: number, ...answers: (Error | Response)[]) {
	const calls: Call[] = [];
	const fetchImpl = (url: string, init: RequestInit) => {
		calls.push({
			body: init.body ? (JSON.parse(String(init.body)) as Call["body"]) : null,
			headers: new Headers(init.headers),
			method: init.method ?? "GET",
			url,
		});
		if (init.method === "GET") {
			return Promise.resolve(Response.json({ type: channelType }));
		}
		if (url.endsWith("/crosspost")) {
			return Promise.resolve(Response.json({ id: "42" }));
		}
		const answer = answers.shift() ?? Response.json({ id: "42" });
		return answer instanceof Error
			? Promise.reject(answer)
			: Promise.resolve(answer);
	};
	return { calls, fetchImpl };
}

const bot = (channelId: string): FeedTarget => ({
	channelId,
	kind: "bot",
	token: "bot-token",
});

beforeAll(async () => {
	if (mongoose.connection.readyState === 0) {
		await mongoose.connect(SERVER_TEST_DB_URL);
	}
	await resetTestDatabase();
}, 60_000);

beforeEach(async () => {
	await DiscordFeedPostModel.deleteMany({});
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("where a feed posts", () => {
	test("the channel list: known feeds with well-formed ids only", () => {
		const value = `tickets=${CHANNEL}, forum=${EVENTS_CHANNEL}\nnope=${CHANNEL_A} x=#staff`;
		expect(feedChannels(value)).toEqual({
			forum: EVENTS_CHANNEL,
			tickets: CHANNEL,
		});
		expect(feedChannels(undefined)).toEqual({});
	});

	test("the staff log and the announcement channels are placed like feeds", () => {
		const env = {
			DISCORD_FEED_CHANNELS: `staff-log=${CHANNEL}, news=${CHANNEL_A}`,
			DISCORD_WEBHOOK_RULES: WEBHOOK,
		};
		expect(feedTarget("staff-log", env, "t")).toEqual(
			expect.objectContaining({ channelId: CHANNEL })
		);
		expect(feedTarget("news", env, "t")).toMatchObject({
			channelId: CHANNEL_A,
		});
		expect(feedTarget("rules", env, "t")).toEqual({
			kind: "webhook",
			url: WEBHOOK,
		});
		expect(feedTarget("updates", env, "t")).toBeNull();
	});

	test("the bot, when it has a token and the feed a channel", () => {
		const env = {
			DISCORD_ACTIVITY_WEBHOOK_URL: WEBHOOK,
			DISCORD_FEED_CHANNELS: `activity=${CHANNEL}`,
		};
		expect(feedTarget("activity", env, "t")).toEqual({
			channelId: CHANNEL,
			kind: "bot",
			token: "t",
		});
	});

	test("the webhook without a token or with a malformed channel", () => {
		const env = {
			DISCORD_FEED_CHANNELS: `tickets=${CHANNEL}`,
			SUPPORT_DISCORD_WEBHOOK_URL: WEBHOOK,
		};
		const webhook = { kind: "webhook" as const, url: WEBHOOK };
		const malformed = { ...env, DISCORD_FEED_CHANNELS: "tickets=#staff" };
		expect(feedTarget("tickets", env, null)).toEqual(webhook);
		expect(feedTarget("tickets", malformed, "t")).toEqual(webhook);
	});

	test("nowhere when neither is set", () => {
		const channelOnly = { DISCORD_FEED_CHANNELS: `votes=${CHANNEL}` };
		expect(feedTarget("votes", {}, "t")).toBeNull();
		expect(feedTarget("votes", channelOnly, null)).toBeNull();
	});

	test("raids use the events' place only when they have none of their own", () => {
		const events = {
			DISCORD_EVENTS_WEBHOOK_URL: WEBHOOK,
			DISCORD_FEED_CHANNELS: `events=${EVENTS_CHANNEL}`,
		};
		const ownWebhook = { ...events, DISCORD_RAIDS_WEBHOOK_URL: OTHER_WEBHOOK };
		expect(feedTarget("raids", events, "t")).toMatchObject({
			channelId: EVENTS_CHANNEL,
		});
		// A raids webhook keeps raids out of the events channel.
		expect(feedTarget("raids", ownWebhook, "t")).toEqual({
			kind: "webhook",
			url: OTHER_WEBHOOK,
		});
	});
});

describe("the bot's token", () => {
	test("from the variable; empty or malformed is none", () => {
		expect(botToken({ DISCORD_BOT_TOKEN: " direct.token " })).toBe(
			"direct.token"
		);
		expect(botToken({ DISCORD_BOT_TOKEN: "with space" })).toBeNull();
		expect(botToken({})).toBeNull();
	});

	test("a message loses the webhook-only name and picture", () => {
		const webhookOnly = { avatar_url: "a", content: "hi", username: "Medic" };
		expect(botMessage(webhookOnly)).toEqual({ content: "hi" });
	});
});

describe("posting as the bot", () => {
	test("posts the same card to the channel with the bot's token", async () => {
		const { calls, fetchImpl } = discord(0);
		const target = bot(CHANNEL_A);
		const deps = { fetchImpl, now: NOW, target };
		const body = { ...card(), username: "Medic" };
		expect(await postToFeed("events", "a", body, {}, deps)).toBe("sent");
		const [post, lookup] = calls;
		expect(post?.url).toBe(`${DISCORD_API}/channels/${CHANNEL_A}/messages`);
		expect(post?.headers.get("authorization")).toBe("Bot bot-token");
		expect(post?.body).toEqual(card());
		// Not an announcement channel: looked up, nothing published.
		expect(lookup?.method).toBe("GET");
		expect(calls).toHaveLength(2);
		expect((await rowOf("a"))?.messageId).toBe("42");
	});

	test("publishes in an announcement channel, asking its type once", async () => {
		const { calls, fetchImpl } = discord(5);
		const deps = { fetchImpl, now: NOW, target: bot("423456789012345678") };
		await postToFeed("announcements", "a", card(), {}, deps);
		await postToFeed("announcements", "b", card(), {}, deps);
		const urls = calls.map(
			(c) => `${c.method} ${c.url.slice(DISCORD_API.length)}`
		);
		expect(urls).toEqual([
			"POST /channels/423456789012345678/messages",
			"GET /channels/423456789012345678",
			"POST /channels/423456789012345678/messages/42/crosspost",
			"POST /channels/423456789012345678/messages",
			"POST /channels/423456789012345678/messages/42/crosspost",
		]);
	});

	test("a failed publish leaves the post sent and never posts it again", async () => {
		const calls: string[] = [];
		const fetchImpl = (url: string, init: RequestInit) => {
			calls.push(`${init.method} ${url}`);
			return Promise.resolve(
				url.endsWith("/messages")
					? Response.json({ id: "42" })
					: new Response(null, { status: 500 })
			);
		};
		const deps = { fetchImpl, now: NOW, target: bot("523456789012345678") };
		const result = await postToFeed("announcements", "a", card(), {}, deps);
		expect(result).toBe("sent");
		await retryPosts({ ...deps, now: after(60 * 60_000) });
		expect((await rowOf("a"))?.state).toBe("sent");
		expect(calls.filter((c) => c.endsWith("/messages"))).toHaveLength(1);
	});

	test("casino and challenge posts stay in our own server", async () => {
		const { calls, fetchImpl } = discord(5);
		const deps = { fetchImpl, now: NOW, target: bot("823456789012345678") };
		expect(await postToFeed("casino", "a", card(), {}, deps)).toBe("sent");
		expect(await postToFeed("challenges", "b", card(), {}, deps)).toBe("sent");
		expect(calls.map((c) => c.method)).toEqual(["POST", "POST"]);
		expect(calls.some((c) => c.url.endsWith("/crosspost"))).toBe(false);
	});

	test("a refused bot post goes through the feed's webhook, once", async () => {
		const { calls, fetchImpl } = discord(
			0,
			new Response("{}", { status: 403 })
		);
		const target = bot("923456789012345678");
		const deps = { fallback: WEBHOOK, fetchImpl, now: NOW, target };
		expect(await postToFeed("events", "a", card(), {}, deps)).toBe("sent");
		expect(calls.map((c) => c.url)).toEqual([
			`${DISCORD_API}/channels/923456789012345678/messages`,
			`${WEBHOOK}?wait=true`,
		]);
		expect(calls[1]?.headers.get("authorization")).toBeNull();
		expect((await rowOf("a"))?.state).toBe("sent");
	});

	test("refused by the bot's channel and the webhook: it waits, then the bot sends it (#1583)", async () => {
		const no = () => new Response("{}", { status: 403 });
		const { calls, fetchImpl } = discord(0, no(), no());
		const target = bot("943456789012345678");
		const deps = { fallback: WEBHOOK, fetchImpl, now: NOW, target };
		expect(await postToFeed("events", "a", card(), {}, deps)).toBe("queued");
		expect(calls).toHaveLength(2);
		const retry = await retryPosts({ ...deps, now: after(60_000) });
		expect(retry).toMatchObject({ refused: [], sent: 1 });
		expect(calls[2]?.url).toBe(
			`${DISCORD_API}/channels/943456789012345678/messages`
		);
		expect(calls[2]?.body).toEqual(calls[0]?.body ?? null);
	});

	test("a refused bot post without a webhook waits, an invalid message fails", async () => {
		const target = bot("933456789012345678");
		const refused = discord(0, new Response("{}", { status: 403 }));
		const noWebhook = { fetchImpl: refused.fetchImpl, now: NOW, target };
		expect(await postToFeed("events", "a", card(), {}, noWebhook)).toBe(
			"queued"
		);
		const invalid = discord(0, new Response("{}", { status: 400 }));
		const deps = { fallback: WEBHOOK, now: NOW, target };
		const { fetchImpl } = invalid;
		expect(
			await postToFeed("events", "b", card(), {}, { ...deps, fetchImpl })
		).toBe("failed");
		expect(invalid.calls).toHaveLength(1);
	});

	test("an exchange order's staff alert comes from the bot, once per order", async () => {
		const { calls, fetchImpl } = discord(0);
		const deps = { fetchImpl, now: NOW, target: bot(CHANNEL) };
		const order = {
			amount: 27,
			id: "6765a1b2c3d4e5f601234567",
			type: "Withdraw Gems" as const,
		};
		expect(await postExchangeAlert(order, deps)).toBe("sent");
		expect(await postExchangeAlert(order, deps)).toBe("duplicate");
		const posts = calls.filter((c) => c.method === "POST");
		expect(posts.map((c) => c.url)).toEqual([
			`${DISCORD_API}/channels/${CHANNEL}/messages`,
		]);
		expect(posts[0]?.headers.get("authorization")).toBe("Bot bot-token");
	});

	test("a rate limit queues it and the retry sends it as the bot", async () => {
		const { calls, fetchImpl } = discord(
			0,
			Response.json({ retry_after: 30 }, { status: 429 })
		);
		const deps = { fetchImpl, now: NOW, target: bot("623456789012345678") };
		expect(await postToFeed("events", "a", card(), {}, deps)).toBe("queued");
		expect((await retryPosts({ ...deps, now: after(60_000) })).sent).toBe(1);
		const posts = calls.filter((c) => c.url.endsWith("/messages"));
		expect(posts).toHaveLength(2);
		expect(posts[1]?.body).toEqual(posts[0]?.body ?? null);
	});

	test("no answer: never sent again", async () => {
		const timeout = new DOMException("timed out", "TimeoutError");
		const { calls, fetchImpl } = discord(0, timeout);
		const deps = { fetchImpl, now: NOW, target: bot("723456789012345678") };
		expect(await postToFeed("events", "a", card(), {}, deps)).toBe("unknown");
		await retryPosts({ ...deps, now: after(60 * 60_000) });
		const again = await postToFeed("events", "a", card(), {}, deps);
		expect(again).toBe("duplicate");
		expect(calls).toHaveLength(1);
	});
});
