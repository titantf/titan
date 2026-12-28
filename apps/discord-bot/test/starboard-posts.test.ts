// Which post a starred message already has (src/starboard.ts, #4198): the API
// is asked first, then the starboard channel is searched. A message never gets
// two posts, and nothing is posted while nobody can say.
import { describe, expect, test } from "bun:test";

import type { DiscordCall } from "../src/discord-queue";
import { createGuildFeatures } from "../src/guild-features";
import { STAR } from "../src/starboard";
import {
	BOT,
	CHAT,
	fakeDiscord,
	flush,
	GUILD,
	openServer,
	STARS,
	USER,
} from "./guild-fixtures";

const MESSAGE = "200000000000000001";
const POST = "200000000000000999";

interface Page {
	json?: unknown;
	status: number;
}
const EMPTY: Page = { json: [], status: 200 };

const row = (id: string, source: string) => ({
	author: { id: BOT },
	embeds: [{ footer: { text: source } }],
	id,
});
/** A full page of posts about other messages, newest first. */
const FULL: Page = {
	json: Array.from({ length: 100 }, (_, i) =>
		row(`2000000000000002${99 - i}`.padEnd(18, "0"), "200000000000000777")
	),
	status: 200,
};

interface Saved {
	posted: boolean;
	postId: string | null;
}

/** One bot start: `api` is what the API keeps, null while it is away. */
function start(
	api: Map<string, Saved> | null | undefined,
	search: (call: DiscordCall) => Page = () => EMPTY,
	{ patch = 200, stars = 3 } = {}
) {
	const logs: string[] = [];
	const asked: unknown[] = [];
	const timers: (() => void)[] = [];
	const discord = fakeDiscord((call) => {
		if (call.method === "GET" && call.path.startsWith(`/channels/${STARS}/`)) {
			return search(call);
		}
		if (call.method !== "GET") {
			return {
				json: { id: POST },
				status: call.method === "PATCH" ? patch : 200,
			};
		}
		return (
			openServer(call) ?? {
				json: {
					author: { id: USER, username: "pyro" },
					content: "a great play",
					id: MESSAGE,
					reactions: [{ count: stars, emoji: { id: null, name: STAR } }],
				},
				status: 200,
			}
		);
	});
	const features = createGuildFeatures(
		{
			guildId: GUILD,
			honeypot: null,
			members: null,
			messages: null,
			moderation: null,
			starboard: { channelId: STARS, min: 3 },
		},
		{
			backend:
				api === undefined
					? null
					: { baseUrl: "https://api.test", token: "backend-token" },
			fetch: (url, init) => {
				expect(url).toBe("https://api.test/api/discord/bot/starboard/post");
				const body = JSON.parse(String(init?.body)) as {
					messageId: string;
					postId?: string | null;
				};
				asked.push(body);
				if (!api) {
					return Promise.resolve(new Response("down", { status: 503 }));
				}
				if (body.postId !== undefined) {
					api.set(body.messageId, { posted: true, postId: body.postId });
				}
				return Promise.resolve(
					Response.json(
						api.get(body.messageId) ?? { posted: false, postId: null }
					)
				);
			},
			log: (line) => logs.push(line),
			send: discord.send,
			setTimeout: (fn) => {
				timers.push(fn);
				return 0 as unknown as ReturnType<typeof setTimeout>;
			},
			token: "unused",
		}
	);
	features.onEvent("READY", { user: { id: BOT } });
	return {
		asked,
		logs,
		async react() {
			features.onEvent("MESSAGE_REACTION_ADD", {
				channel_id: CHAT,
				emoji: { id: null, name: STAR },
				guild_id: GUILD,
				message_id: MESSAGE,
				user_id: USER,
			});
			for (const fn of timers.splice(0)) {
				fn();
			}
			await flush();
			await features.settled();
		},
		searches: () =>
			discord.calls
				.filter((c) => c.method === "GET" && c.path.includes("?after="))
				.map((c) => c.path),
		writes: () =>
			discord.calls.filter((c) => c.method !== "GET").map((c) => c.method),
	};
}

describe("a starred message after a restart", () => {
	test("the API knows its post: edited, the channel is not searched", async () => {
		const api = new Map<string, Saved>();
		const first = start(api);
		await first.react();
		expect(first.writes()).toEqual(["POST"]);
		expect(api.get(MESSAGE)).toEqual({ posted: true, postId: POST });

		const second = start(api, undefined, { stars: 5 });
		await second.react();
		expect(second.writes()).toEqual(["PATCH"]);
		expect(second.searches()).toEqual([]);
	});

	test("it lost stars: the post shows the new count", async () => {
		const api = new Map<string, Saved>([
			[MESSAGE, { posted: true, postId: POST }],
		]);
		const bot = start(api, undefined, { stars: 1 });
		await bot.react();
		expect(bot.writes()).toEqual(["PATCH"]);
	});

	test("a post staff deleted stays deleted", async () => {
		const api = new Map<string, Saved>([
			[MESSAGE, { posted: true, postId: POST }],
		]);
		const first = start(api, undefined, { patch: 404, stars: 4 });
		await first.react();
		expect(first.writes()).toEqual(["PATCH"]);
		expect(api.get(MESSAGE)).toEqual({ posted: true, postId: null });

		const second = start(api, undefined, { stars: 6 });
		await second.react();
		expect(second.writes()).toEqual([]);
	});

	test("an older post is found on a later page and kept from then on", async () => {
		const api = new Map<string, Saved>();
		const bot = start(
			api,
			({ path }) =>
				path.includes(`after=${MESSAGE}&`)
					? FULL
					: { json: [row(POST, MESSAGE)], status: 200 },
			{ stars: 7 }
		);
		await bot.react();
		expect(bot.searches()).toHaveLength(2);
		expect(bot.writes()).toEqual(["PATCH"]);
		expect(api.get(MESSAGE)).toEqual({ posted: true, postId: POST });
	});
});

describe("nobody can say whether it has a post", () => {
	test("the API is away: nothing is posted, with one warning", async () => {
		const bot = start(null);
		await bot.react();
		await bot.react();
		expect(bot.writes()).toEqual([]);
		expect(bot.asked).toHaveLength(2);
		expect(bot.logs.filter((l) => l.includes("API"))).toHaveLength(1);
	});

	test("the channel cannot be read: the next star tries again", async () => {
		let status = 500;
		const bot = start(undefined, () => ({ json: [], status }));
		await bot.react();
		expect(bot.writes()).toEqual([]);
		status = 200;
		await bot.react();
		expect(bot.writes()).toEqual(["POST"]);
	});
});
