// Staff log posts and staff announcements (#1339): as the titan.tf bot in their
// channel, through the webhook when there is none or Discord refuses the bot.
// Nothing reaches Discord: every request is a fake.
import { describe, expect, test } from "bun:test";

import { DISCORD_UNCLEAR, postAnnouncement } from "../admin/discord";
import { postAdminDiscord } from "../game/server-admin/notify";
import { DISCORD_API } from "./bot";
import type { PlaceDeps } from "./place";

const NEWS_CHANNEL = "123456789012345678";
const STAFF_CHANNEL = "223456789012345678";
const NEWS_WEBHOOK = "https://discord.com/api/webhooks/1/news";
const STAFF_WEBHOOK = "https://discord.com/api/webhooks/2/staff";
const AS_BOT = `${DISCORD_API}/channels/${NEWS_CHANNEL}/messages`;
const AS_BOT_STAFF = `${DISCORD_API}/channels/${STAFF_CHANNEL}/messages`;

const channels = {
	DISCORD_FEED_CHANNELS: `news=${NEWS_CHANNEL},staff-log=${STAFF_CHANNEL}`,
};
const webhooks = {
	DISCORD_WEBHOOK_NEWS: NEWS_WEBHOOK,
	GAME_ADMIN_DISCORD_WEBHOOK: STAFF_WEBHOOK,
};
const embed = { color: "#ff0000", message: "Text", title: "Title" };

/** Discord answering with `statuses` in turn, then 200. */
function discord(env: PlaceDeps["env"], ...statuses: number[]) {
	const calls: { authorization: string | null; body: string; url: string }[] =
		[];
	const fetchImpl = ((url: string, init: RequestInit) => {
		calls.push({
			authorization: new Headers(init.headers).get("authorization"),
			body: String(init.body),
			url,
		});
		return Promise.resolve(
			new Response("{}", { status: statuses.shift() ?? 200 })
		);
	}) as unknown as typeof fetch;
	return { calls, deps: { env, fetchImpl, token: "bot-token" } };
}

describe("a staff announcement", () => {
	test("comes from the bot, once, and mentions nobody", async () => {
		const { calls, deps } = discord({ ...channels, ...webhooks });
		await postAnnouncement("news", embed, deps);
		expect(calls.map((c) => c.url)).toEqual([AS_BOT]);
		expect(calls[0]?.authorization).toBe("Bot bot-token");
		expect(JSON.parse(calls[0]?.body ?? "")).toEqual({
			allowed_mentions: { parse: [] },
			embeds: [{ color: 0xff_00_00, description: "Text", title: "Title" }],
		});
	});

	test("goes through the webhook when Discord refuses the bot, without its token", async () => {
		const { calls, deps } = discord({ ...channels, ...webhooks }, 403);
		await postAnnouncement("news", embed, deps);
		expect(calls.map((c) => c.url)).toEqual([AS_BOT, NEWS_WEBHOOK]);
		expect(calls[1]?.authorization).toBeNull();
	});

	test("a post the bot may have made never goes out a second time", async () => {
		const { calls, deps } = discord({ ...channels, ...webhooks }, 504);
		await expect(postAnnouncement("news", embed, deps)).rejects.toMatchObject({
			code: DISCORD_UNCLEAR,
		});
		expect(calls).toHaveLength(1);
	});

	test("a channel with neither is not set up", async () => {
		const { calls, deps } = discord(channels);
		await expect(postAnnouncement("rules", embed, deps)).rejects.toMatchObject({
			code: "DISCORD_NOT_CONFIGURED",
		});
		expect(calls).toHaveLength(0);
	});
});

describe("a staff log post", () => {
	test("comes from the bot in its own channel, no webhook needed", async () => {
		const { calls, deps } = discord(channels);
		expect(await postAdminDiscord("Ban", "Who and why", deps)).toBe(true);
		expect(calls.map((c) => c.url)).toEqual([AS_BOT_STAFF]);
	});

	test("goes through the webhook without a channel or when the bot is refused", async () => {
		const noChannel = discord(webhooks);
		expect(await postAdminDiscord("Ban", "Why", noChannel.deps)).toBe(true);
		expect(noChannel.calls.map((c) => c.url)).toEqual([STAFF_WEBHOOK]);
		const refused = discord({ ...channels, ...webhooks }, 403);
		expect(await postAdminDiscord("Ban", "Why", refused.deps)).toBe(true);
		expect(refused.calls.map((c) => c.url)).toEqual([
			AS_BOT_STAFF,
			STAFF_WEBHOOK,
		]);
	});

	test("shows names, servers and reasons as they are written", async () => {
		const { calls, deps } = discord(channels);
		await postAdminDiscord(
			"In-game ban",
			'_x_*Pro* banned "1" (||Bo||) on Titan.TF | MvM: ~~no~~',
			deps
		);
		expect(JSON.parse(calls[0]?.body ?? "").embeds[0]).toMatchObject({
			description:
				'\\_x\\_\\*Pro\\* banned "1" \\(\\|\\|Bo\\|\\|\\) on Titan.TF \\| MvM: \\~\\~no\\~\\~',
			title: "In-game ban",
		});
	});

	test("is off with neither", async () => {
		const { calls, deps } = discord({});
		expect(await postAdminDiscord("Ban", "Why", deps)).toBe(false);
		expect(calls).toHaveLength(0);
	});
});
