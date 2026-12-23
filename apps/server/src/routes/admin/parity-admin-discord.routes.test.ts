// Regressions for the parity2 / admin review (r5), announcements: blog posts
// announced once on Discord, activity relays without mentions, staff alerts
// through postJsonWebhook and the Titan+ grant's in-game broadcast.
import { describe, expect, test } from "bun:test";
import {
	BlogPostModel,
	DiscordFeedPostModel,
	GameServerModel,
	RconCommandModel,
} from "@hype/db";

import { cardOf, waitForPost } from "../../testing/discord-webhooks";
import {
	ANNOUNCE_ROLE_ID,
	loadParityAdminSuite,
} from "./parity-admin.fixtures";

const { call, makeUser, staff, webhook } = await loadParityAdminSuite();
const { postAdminDiscord } = await import(
	"../../services/game/server-admin/notify"
);
const { webhookFailureCount } = await import("../../lib/webhook");

const blogBody = (visible: boolean) => ({
	content: "Release notes",
	title: "Big update",
	visible,
});

describe("Discord announcements (parity2-blog-patch-discord-announce-missing)", () => {
	test("a blog post is announced once, with only the configured role pinged", async () => {
		const draft = await call("POST", "/api/social/blog", {
			body: blogBody(false),
			user: staff.admin,
		});
		expect(draft.status).toBe(201);
		const { id } = (await draft.json()) as { id: string };
		expect(webhook.posted).toHaveLength(0);

		const publish = await call("PATCH", `/api/social/blog/${id}`, {
			body: blogBody(true),
			user: staff.admin,
		});
		expect(publish.status).toBe(200);
		expect(webhook.posted).toHaveLength(1);
		const [msg] = webhook.posted;
		expect(msg?.url).toContain("/announce");
		expect(msg?.body.content).toBe(`<@&${ANNOUNCE_ROLE_ID}>`);
		expect(cardOf(msg)).toMatchObject({
			description: "Release notes",
			title: "Big update",
		});
		expect(cardOf(msg)?.url).toEndWith(`/blog/${id}`);
		expect(msg?.body.allowed_mentions).toEqual({
			parse: [],
			roles: [ANNOUNCE_ROLE_ID],
		});
		expect(
			(await BlogPostModel.findById(id).lean())?.announcedAt
		).toBeInstanceOf(Date);

		// Hide and publish again, edit while visible: no repost.
		await call("PATCH", `/api/social/blog/${id}`, {
			body: blogBody(false),
			user: staff.admin,
		});
		await call("PATCH", `/api/social/blog/${id}`, {
			body: blogBody(true),
			user: staff.admin,
		});
		expect(webhook.posted).toHaveLength(1);
	});

	test("a refused announcement goes out on the next publish", async () => {
		webhook.status = 404;
		const created = await call("POST", "/api/social/blog", {
			body: blogBody(true),
			user: staff.admin,
		});
		const { id } = (await created.json()) as { id: string };
		expect(webhook.posted).toHaveLength(1);
		expect((await BlogPostModel.findById(id).lean())?.announcedAt).toBeFalsy();

		webhook.status = 204;
		for (const visible of [false, true]) {
			// biome-ignore lint/performance/noAwaitInLoops: hidden, then published again
			await call("PATCH", `/api/social/blog/${id}`, {
				body: blogBody(visible),
				user: staff.admin,
			});
		}
		expect(webhook.posted).toHaveLength(2);
	});

	test("an announcement Discord can not take now is queued, not lost or doubled", async () => {
		webhook.status = 500;
		const created = await call("POST", "/api/social/blog", {
			body: blogBody(true),
			user: staff.admin,
		});
		const { id } = (await created.json()) as { id: string };
		const queued = await DiscordFeedPostModel.findOne({
			feed: "announcements",
			key: new RegExp(`^blog:${id}:`),
		}).lean();
		expect(queued?.state).toBe("queued");
		expect(
			(await BlogPostModel.findById(id).lean())?.announcedAt
		).toBeInstanceOf(Date);
	});

	test("new activity posts are relayed without mentions (parity2-social-discord-relay-missing)", async () => {
		const player = await makeUser("user");
		const res = await call("POST", "/api/social/posts", {
			body: { content: "hello @everyone" },
			user: player,
		});
		expect(res.status).toBe(201);
		const relay = await waitForPost(webhook.posted, "/activity");
		expect(relay.body.allowed_mentions).toEqual({ parse: [] });
		expect(cardOf(relay)?.title).toBe("New post");
	});

	test("staff alerts log non-2xx answers (parity2-support-webhook-bypasses-postJsonWebhook)", async () => {
		webhook.status = 404;
		const before = webhookFailureCount("game.admin.discord");
		expect(await postAdminDiscord("t", "d")).toBe(false);
		expect(webhookFailureCount("game.admin.discord")).toBe(before + 1);
		expect(webhook.posted[0]?.body.allowed_mentions).toEqual({ parse: [] });
	});
});

describe("Titan+ grant broadcast (parity2-plus-grant-ingame-broadcast-missing)", () => {
	test("a staff grant queues the chat and center announcement on every server", async () => {
		const player = await makeUser("user", 'Evil"; quit;');
		await GameServerModel.create({ address: "127.0.0.1:27015", enabled: true });
		const res = await call("POST", "/api/commerce/admin/plus", {
			body: {
				amountCents: 1200,
				currency: "SGD",
				months: 2,
				steamId: player.steamId,
			},
			user: staff.root,
		});
		expect(res.status).toBe(200);
		const rows = await RconCommandModel.find({}).lean();
		const chat = rows.find((r) => r.command.startsWith("sm_ga_chat"));
		const center = rows.find((r) => r.command.startsWith("sm_ga_center"));
		// First-time subscriber: 2 + 1 bonus month; the name is RCON-safe.
		expect(center?.command).toBe(
			"sm_ga_center Evil quit has just paid S$12 for 3 months of Titan+!"
		);
		expect(chat?.command).toContain("{titanpink}Evil quit {titanwhite}");
	});
});
