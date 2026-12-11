// Security regressions (r6 review, area "security") over HTTP:
// - security-ratelimit-ipv6-rotation: IP limits bucket IPv6 by /64;
// - security-expired-staff-inline-role-checks: an expired staff grant loses
//   inline `hasRole` powers (forum staff delete) on the next request;
// - security-ban-appeal-toctou: concurrent appeals create one ticket;
// - security-discord-activity-relay-injection: the community relay carries no
//   raw user Markdown / links.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	FORUM_DELETED,
	ForumThreadModel,
	mongoose,
	RoleGrantModel,
	SupportTicketModel,
	UserModel,
} from "@hype/db";

import { clearTestDatabase, resetTestDatabase } from "../testing/db";
import { captureDiscordWebhooks } from "../testing/discord-webhooks";
import type { SessionUser } from "../testing/session-users";
import { sessionUserFactory } from "../testing/session-users";
import { loadTestApp } from "../testing/test-app";
import { createTestClient } from "../testing/test-client";

const { app, authEnv, ENV } = await loadTestApp({
	DISCORD_ACTIVITY_WEBHOOK_URL: "https://discord.com/api/webhooks/2/activity",
});
const { signBanToken } = await import("@hype/auth/lib/ban-token");
const { clearGrantExpiryCache } = await import("../services/core/roles");
const { escapeDiscordText, truncateEscaped } = await import(
	"../services/social/announce"
);

const ORIGIN = authEnv.origin;
const call = createTestClient(app, { origin: ORIGIN });
const newUser = sessionUserFactory(authEnv, {
	steamIdBase: 76_561_198_600_000_000n,
});
const makeUser = (role: string, name?: string): Promise<SessionUser> =>
	newUser(role, { name });

/** Outbound Discord webhook calls captured from the global fetch. */
const { posted } = captureDiscordWebhooks();

beforeAll(async () => {
	// The appeal lock row relies on the unique `rate_limits.key` index: the
	// reset re-ensures every model's indexes.
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

/* ------------------------------ IPv6 /64 --------------------------------- */

describe("IP rate limits bucket IPv6 by /64 (security-ratelimit-ipv6-rotation)", () => {
	const report = (ip: string) =>
		app.request("/api/core/client-errors", {
			body: JSON.stringify({ app: "web", message: "boom" }),
			headers: { "content-type": "application/json", "x-forwarded-for": ip },
			method: "POST",
		});

	test("35 addresses in one /64 hit 429 on client-errors (30/min)", async () => {
		const statuses: number[] = [];
		for (let i = 1; i <= 35; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after another
			statuses.push((await report(`2001:db8:a:b::${i.toString(16)}`)).status);
		}
		expect(statuses.slice(0, 30).every((s) => s === 204)).toBe(true);
		expect(statuses.slice(30)).toEqual([429, 429, 429, 429, 429]);
		// Another /64 has its own budget.
		expect((await report("2001:db8:a:c::1")).status).toBe(204);
	});
});

/* --------------------------- staff expiry --------------------------------- */

describe("expired staff grant loses inline staff powers (security-expired-staff-inline-role-checks)", () => {
	test("an expired-grant mod can not staff-delete another user's thread", async () => {
		const author = await makeUser("user");
		const created = await call("POST", "/api/forum/threads", {
			body: { message: "hello", tagIds: [], title: "thread" },
			user: author,
		});
		expect(created.status).toBe(201);
		const { id } = (await created.json()) as { id: string };

		const expired = await makeUser("mod");
		await RoleGrantModel.create({
			expiresAt: new Date(Date.now() - 60_000),
			flags: "o",
			nickname: "expired",
			steamId: expired.steamId,
		});
		clearGrantExpiryCache();
		const res = await call("DELETE", `/api/forum/threads/${id}`, {
			user: expired,
		});
		expect(res.status).toBe(403);
		const thread = await ForumThreadModel.findById(id).lean();
		expect(thread?.deleted).toBe(FORUM_DELETED.none);
		expect((await UserModel.findById(expired.id).lean())?.role).toBe("user");

		// A live grant still has the power.
		const live = await makeUser("mod");
		await RoleGrantModel.create({
			expiresAt: new Date(Date.now() + 86_400_000),
			flags: "o",
			nickname: "live",
			steamId: live.steamId,
		});
		const ok = await call("DELETE", `/api/forum/threads/${id}`, { user: live });
		expect(ok.status).toBe(200);
		expect((await ForumThreadModel.findById(id).lean())?.deleted).toBe(
			FORUM_DELETED.admin
		);
	});
});

/* ----------------------------- ban appeal --------------------------------- */

describe("concurrent ban appeals (security-ban-appeal-toctou)", () => {
	test("Promise.all of 5 appeals creates exactly one ticket", async () => {
		const player = await makeUser("user");
		const mod = await makeUser("admin");
		const ban = await call("POST", `/api/admin/users/${player.id}/ban`, {
			body: { reason: "cheating" },
			user: mod,
		});
		expect(ban.status).toBe(200);
		const token = signBanToken(ENV.BETTER_AUTH_SECRET, player.steamId);
		const responses = await Promise.all(
			Array.from({ length: 5 }, (_, i) =>
				app.request("/api/core/bans/appeal", {
					body: JSON.stringify({
						message: `This ban is a mistake, please check the demo (${i}).`,
						token,
					}),
					headers: {
						"content-type": "application/json",
						origin: ORIGIN,
						"x-forwarded-for": `198.51.100.${10 + i}`,
					},
					method: "POST",
				})
			)
		);
		const statuses = responses.map((r) => r.status).sort();
		expect(statuses).toEqual([200, 200, 200, 200, 201]);
		const numbers = new Set(
			await Promise.all(
				responses.map(
					async (r) => ((await r.json()) as { number: number }).number
				)
			)
		);
		expect(numbers.size).toBe(1);
		expect(
			await SupportTicketModel.countDocuments({
				category: "Appeal a Ban",
				userId: player.id,
			})
		).toBe(1);
	});
});

/* --------------------------- Discord relay -------------------------------- */

describe("activity relay carries no raw user Markdown (security-discord-activity-relay-injection)", () => {
	const payload =
		"Official notice\n# FREE ITEMS\n> claim at [titan.tf](https://evil.example/x) **now** `code` ||spoiler|| <t:1:R> https://discord.gg/evil";

	test("a new post relays its link only (legacy add_post.php)", async () => {
		const player = await makeUser("user", "**Staff**");
		const res = await call("POST", "/api/social/posts", {
			body: { content: payload },
			user: player,
		});
		expect(res.status).toBe(201);
		const postId = ((await res.json()) as { post: { id: string } }).post.id;
		const relay = posted.find((p) => p.url.includes("/activity"));
		expect(relay?.body.allowed_mentions).toEqual({ parse: [] });
		expect(String(relay?.body.content)).toMatch(
			new RegExp(`^New Post https?://\\S+/activity/${postId}$`, "u")
		);
		expect(String(relay?.body.content)).not.toContain("evil");
		expect(String(relay?.body.content)).not.toContain("Staff");
	});

	test("a reply relay is escaped, one line, link-free and embed-suppressed", async () => {
		const author = await makeUser("user");
		const created = await call("POST", "/api/social/posts", {
			body: { content: "a normal post" },
			user: author,
		});
		const postId = ((await created.json()) as { post: { id: string } }).post.id;
		posted.length = 0;
		const replier = await makeUser("user", "**Staff**");
		const res = await call("POST", `/api/social/posts/${postId}/comments`, {
			body: { content: payload },
			user: replier,
		});
		expect(res.status).toBe(201);
		const relay = posted.find((p) => p.url.includes("/activity"));
		const content = String(relay?.body.content);
		expect(relay?.body.flags).toBe(4);
		expect(relay?.body.allowed_mentions).toEqual({ parse: [] });
		expect(content).not.toContain("\n");
		expect(content).toStartWith("\\*\\*Staff\\*\\* replied: ");
		expect(content).toContain("\\[titan.tf\\]\\(https:​//evil.example/x\\)");
		expect(content).toContain("\\# FREE ITEMS \\> claim");
		expect(content).toContain("\\`code\\` \\|\\|spoiler\\|\\| \\<t:1:R\\>");
		expect(content).not.toContain("https://discord.gg");
		expect(content).toEndWith(`/activity/${postId}`);
	});

	test("escapeDiscordText / truncateEscaped", () => {
		expect(escapeDiscordText("a_b*c~d")).toBe("a\\_b\\*c\\~d");
		expect(escapeDiscordText("line1\r\n\n  line2")).toBe("line1 line2");
		expect(escapeDiscordText("see http://x.y")).toBe("see http:​//x.y");
		expect(escapeDiscordText("back\\slash")).toBe("back\\\\slash");
		// Never cut between a backslash and the character it escapes.
		const escaped = escapeDiscordText("ab*cd");
		expect(escaped).toBe("ab\\*cd");
		expect(truncateEscaped(escaped, 4)).toBe("ab…");
		expect(truncateEscaped(escaped, 5)).toBe("ab\\*…");
		expect(truncateEscaped("abcdef", 4)).toBe("abc…");
		expect(truncateEscaped("abc", 4)).toBe("abc");
	});
});
