// The Discord outbox and the outside news feeds, against the test database.
// Nothing here reaches Discord, Steam or X: every request is a fake.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import {
	DiscordFeedPostModel,
	DiscordFeedSourceModel,
	mongoose,
} from "@hype/db";

import { postsDone } from "../../lib/discord-work";
import { absoluteSiteUrl } from "../../lib/site";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { warnedBy } from "../../testing/warned";
import { cardMessage } from "./card";
import { postToFeed, retryPosts } from "./post";
import {
	checkSource,
	NEWS_MAX_PER_CHECK,
	type Source,
	type SourceItem,
} from "./sources";
import { fetchXPosts } from "./x-posts";

const WEBHOOK = "https://discord.com/api/webhooks/1/test";
const MINUTE = 60_000;
// Today: the database deletes old posts by itself, also during a test.
const NOW = new Date(Math.floor(Date.now() / MINUTE) * MINUTE);
const after = (ms: number) => new Date(NOW.getTime() + ms);

/** Discord answering with each of `answers` in turn, then 200. */
function discord(...answers: (Error | Response)[]) {
	const bodies: Record<string, unknown>[] = [];
	const fetchImpl = (_url: string, init: RequestInit) => {
		bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
		const answer = answers.shift() ?? Response.json({ id: "42" });
		return answer instanceof Error
			? Promise.reject(answer)
			: Promise.resolve(answer);
	};
	return { bodies, fetchImpl };
}

const card = (title = "Hello") => cardMessage({ title, url: "/events" });
const rowOf = (key: string) => DiscordFeedPostModel.findOne({ key }).lean();

beforeAll(async () => {
	if (mongoose.connection.readyState === 0) {
		await mongoose.connect(SERVER_TEST_DB_URL);
	}
	await resetTestDatabase();
}, 60_000);

beforeEach(async () => {
	await Promise.all([
		DiscordFeedPostModel.deleteMany({}),
		DiscordFeedSourceModel.deleteMany({}),
	]);
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("posting", () => {
	test("a picture kept on the site goes out with its full address", () => {
		const pictureOf = (image: string) => {
			const [embed] = cardMessage({ image, title: "Hello" }).embeds as {
				image?: { url: string };
			}[];
			return embed?.image?.url;
		};
		expect(pictureOf("/art/a.webp")).toBe(absoluteSiteUrl("/art/a.webp"));
		expect(pictureOf("https://media.titan.tf/a.png")).toBe(
			"https://media.titan.tf/a.png"
		);
	});

	test("a feed without a webhook posts and stores nothing", async () => {
		const { bodies, fetchImpl } = discord();
		expect(
			await postToFeed("events", "a", card(), {}, { fetchImpl, webhook: null })
		).toBe("off");
		expect(bodies).toHaveLength(0);
		expect(await DiscordFeedPostModel.countDocuments()).toBe(0);
	});

	test("the same key goes out once, also when posted at the same moment", async () => {
		const { bodies, fetchImpl } = discord();
		const deps = { fetchImpl, now: NOW, webhook: WEBHOOK };
		const results = await Promise.all(
			[1, 2, 3].map(() => postToFeed("events", "a", card(), {}, deps))
		);
		expect(results.sort()).toEqual(["duplicate", "duplicate", "sent"]);
		expect(bodies).toHaveLength(1);
		expect(bodies[0]?.allowed_mentions).toEqual({ parse: [] });
		const row = await rowOf("a");
		expect(row?.messageId).toBe("42");
		expect(row?.body).toBeUndefined();
	});

	test("a shutdown waits for a post nobody else waits for", async () => {
		const asked = Promise.withResolvers<void>();
		const answer = Promise.withResolvers<Response>();
		const fetchImpl = () => {
			asked.resolve();
			return answer.promise;
		};
		const steps: string[] = [];
		postToFeed("events", "a", card(), {}, { fetchImpl, webhook: WEBHOOK });
		const done = postsDone().then(() => steps.push("done"));
		await asked.promise;
		expect((await rowOf("a"))?.state).toBe("sending");
		steps.push("answered");
		answer.resolve(Response.json({ id: "42" }));
		await done;
		expect(steps).toEqual(["answered", "done"]);
		expect((await rowOf("a"))?.state).toBe("sent");
	});

	test("a rate limit waits as long as Discord says, then the retry sends it", async () => {
		const { bodies, fetchImpl } = discord(
			Response.json({ retry_after: 90 }, { status: 429 })
		);
		const deps = { fetchImpl, now: NOW, webhook: WEBHOOK };
		expect(await postToFeed("events", "a", card(), {}, deps)).toBe("queued");
		expect((await rowOf("a"))?.nextAttemptAt).toEqual(after(90_000));
		expect((await retryPosts({ ...deps, now: after(MINUTE) })).sent).toBe(0);
		expect((await retryPosts({ ...deps, now: after(2 * MINUTE) })).sent).toBe(
			1
		);
		expect(bodies).toHaveLength(2);
		expect(bodies[1]).toEqual(bodies[0] as Record<string, unknown>);
		expect((await rowOf("a"))?.state).toBe("sent");
	});

	test("a post that may have gone out is never sent again", async () => {
		const timeout = new DOMException("timed out", "TimeoutError");
		const { bodies, fetchImpl } = discord(timeout);
		const deps = { fetchImpl, now: NOW, webhook: WEBHOOK };
		expect(await postToFeed("events", "a", card(), {}, deps)).toBe("unknown");
		await retryPosts({ ...deps, now: after(60 * MINUTE) });
		expect(await postToFeed("events", "a", card(), {}, deps)).toBe("duplicate");
		expect(bodies).toHaveLength(1);
	});

	test("one that never left is queued, and dropped once it is too late", async () => {
		const refused = Object.assign(new Error("no"), { code: "ECONNREFUSED" });
		const { bodies, fetchImpl } = discord(refused);
		const deps = { fetchImpl, now: NOW, webhook: WEBHOOK };
		expect(
			await postToFeed(
				"events",
				"a",
				card(),
				{ staleAt: after(5 * MINUTE) },
				deps
			)
		).toBe("queued");
		const { events, result: late } = await warnedBy(
			"discord-feed.dropped",
			() => retryPosts({ ...deps, now: after(6 * MINUTE) })
		);
		expect(late.failed).toBe(1);
		expect(events).toMatchObject([
			{ feed: { name: "events", reason: "too-late" } },
		]);
		expect((await rowOf("a"))?.state).toBe("failed");
		expect(bodies).toHaveLength(1);
	});

	test("an invalid post is not tried again, one cut off by a restart neither", async () => {
		const { bodies, fetchImpl } = discord(new Response(null, { status: 400 }));
		const deps = { fetchImpl, now: NOW, webhook: WEBHOOK };
		expect(await postToFeed("events", "a", card(), {}, deps)).toBe("failed");
		await DiscordFeedPostModel.create({
			body: card(),
			createdAt: NOW,
			feed: "events",
			key: "b",
			staleAt: after(60 * MINUTE),
			state: "sending",
			updatedAt: NOW,
		});
		const retry = await retryPosts({ ...deps, now: after(10 * MINUTE) });
		expect(retry.cutOff).toBe(1);
		expect((await rowOf("b"))?.state).toBe("unknown");
		expect(bodies).toHaveLength(1);
	});

	test("a refused post waits for the repair, and is given up when out of date (#1583)", async () => {
		const gone = () => new Response(null, { status: 404 });
		const { bodies, fetchImpl } = discord(gone(), gone(), gone());
		const deps = { fetchImpl, now: NOW, webhook: WEBHOOK };
		const soon = { staleAt: after(5 * MINUTE) };
		expect(await postToFeed("events", "a", card(), {}, deps)).toBe("queued");
		expect(await postToFeed("votes", "b", card(), soon, deps)).toBe("queued");
		// Still refused: "a" waits on, and staff hear which feeds wait.
		await DiscordFeedPostModel.updateOne(
			{ key: "b" },
			{ $set: { nextAttemptAt: after(6 * MINUTE) } }
		);
		const still = await retryPosts({ ...deps, now: after(2 * MINUTE) });
		expect(still).toMatchObject({ failed: 0, queued: 1, sent: 0 });
		expect(still.refused.sort()).toEqual(["events", "votes"]);
		// Repaired: "a" goes out, "b" is too late.
		const repaired = await retryPosts({ ...deps, now: after(10 * MINUTE) });
		expect(repaired).toMatchObject({ failed: 1, refused: [], sent: 1 });
		expect((await rowOf("a"))?.state).toBe("sent");
		expect((await rowOf("b"))?.state).toBe("failed");
		expect(bodies).toHaveLength(4);
	});
});

describe("outside news", () => {
	const item = (key: string, publishedAt: Date | null = NOW): SourceItem => ({
		excerpt: `About ${key}`,
		key,
		link: `https://example.com/${key}`,
		publishedAt,
		title: key,
	});
	const source = (read: Source["read"]): Source => ({
		author: "Test",
		feed: "tf2-news",
		footer: "example.com",
		read,
		ready: () => true,
	});
	const listing = (...items: SourceItem[]) =>
		source(() => Promise.resolve({ items, next: { etag: "v1" } }));

	test("off: the source is not even asked", async () => {
		let asked = 0;
		const check = await checkSource(
			source(() => {
				asked += 1;
				return Promise.resolve({ items: [], next: {} });
			}),
			{ webhook: null }
		);
		expect(check.status).toBe("off");
		expect(asked).toBe(0);
		expect(await DiscordFeedSourceModel.countDocuments()).toBe(0);
	});

	test("the first check posts nothing, later ones only what is new and recent", async () => {
		const { bodies, fetchImpl } = discord();
		const deps = { fetchImpl, now: NOW, webhook: WEBHOOK };
		const first = await checkSource(listing(item("b"), item("a")), deps);
		expect(first.status).toBe("primed");
		expect(bodies).toHaveLength(0);

		const old = item("old", after(-10 * 24 * 60 * MINUTE));
		const next = listing(item("d"), item("c"), old, item("b"), item("a"));
		expect((await checkSource(next, deps)).posted).toBe(2);
		expect((await checkSource(next, deps)).posted).toBe(0);
		const titles = bodies.map(
			(b) => (b.embeds as { title: string }[])[0]?.title
		);
		expect(titles).toEqual(["c", "d"]);
		expect((await rowOf("old"))?.state).toBe("skipped");
		expect((await DiscordFeedSourceModel.findOne().lean())?.etag).toBe("v1");
	});

	test("a burst posts the newest few and drops the rest", async () => {
		const { bodies, fetchImpl } = discord();
		const deps = { fetchImpl, now: NOW, webhook: WEBHOOK };
		await checkSource(listing(), deps);
		const burst = listing(
			...Array.from({ length: 8 }, (_, i) => item(`n${8 - i}`))
		);
		await checkSource(burst, deps);
		await checkSource(burst, deps);
		expect(bodies).toHaveLength(NEWS_MAX_PER_CHECK);
		expect((await rowOf("n8"))?.state).toBe("sent");
		expect((await rowOf("n1"))?.state).toBe("skipped");
	});

	test("failures are counted until the source answers again", async () => {
		const { fetchImpl } = discord();
		const deps = { fetchImpl, now: NOW, webhook: WEBHOOK };
		const down = source(() => Promise.reject(new Error("HTTP 503")));
		expect((await checkSource(down, deps)).failures).toBe(1);
		expect((await checkSource(down, deps)).failures).toBe(2);
		expect((await checkSource(listing(), deps)).failures).toBe(0);
		expect((await DiscordFeedSourceModel.findOne().lean())?.failures).toBe(0);
	});
});

describe("X", () => {
	test("looks the account up once and then asks for newer posts only", async () => {
		const asked: string[] = [];
		const xFetch = (url: string, init: RequestInit) => {
			asked.push(url);
			expect(new Headers(init.headers).get("authorization")).toBe("Bearer t");
			return Promise.resolve(
				url.includes("/by/username/")
					? Response.json({ data: { id: "7" } })
					: Response.json({
							data: [
								{
									created_at: "2026-05-01T11:00:00Z",
									id: "101",
									text: "New map\nOut now",
								},
							],
							meta: { newest_id: "101" },
						})
			);
		};
		const deps = { xFetch, xToken: "t" };
		const first = await fetchXPosts("titan_tf", {}, deps);
		expect(first.next).toEqual({ remoteId: "7", sinceId: "101" });
		expect(first.items[0]).toMatchObject({
			key: "101",
			link: "https://x.com/titan_tf/status/101",
			title: "New map",
		});
		await fetchXPosts("titan_tf", first.next, deps);
		expect(asked).toHaveLength(3);
		expect(asked[2]).toContain("since_id=101");
	});

	test("an answer that is not 200 is a failure", async () => {
		const deps = {
			xFetch: () => Promise.resolve(new Response("no", { status: 401 })),
			xToken: "t",
		};
		await expect(fetchXPosts("titan_tf", {}, deps)).rejects.toThrow("401");
	});
});
