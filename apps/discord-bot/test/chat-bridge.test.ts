// Global chat in a Discord channel (src/chat-bridge.ts): what the bot posts
// there, what it hands to the API and what it leaves alone. No network.
import { describe, expect, spyOn, test } from "bun:test";

import {
	chatConfig,
	createChatBridge,
	messagesOf,
	plainMessage,
} from "../src/chat-bridge";
import type { DiscordAnswer, DiscordCall } from "../src/discord-queue";
import { Intent } from "../src/intents";
import {
	BOT,
	CHAT,
	fakeDiscord,
	flush,
	MOD,
	SECRET_TEXT,
	USER,
} from "./guild-fixtures";

const MESSAGE = "100000000000000050";

interface Sent {
	body: unknown;
	path: string;
}

/** A listen call that stays open until the bot gives it up. */
const OPEN = "open";

const answerOf = (
	answer: Error | object | typeof OPEN,
	signal: AbortSignal | null | undefined
): Promise<Response> => {
	if (answer === OPEN) {
		return new Promise((_, reject) => {
			signal?.addEventListener("abort", () => reject(new Error("given up")));
		});
	}
	if (answer instanceof Error) {
		return Promise.reject(answer);
	}
	return Promise.resolve(
		answer instanceof Response ? answer : Response.json(answer)
	);
};

/** The bridge with a fake API (`answers` in turn) and a fake Discord. */
function setup(
	answers: (Error | object | typeof OPEN)[] = [],
	discord = fakeDiscord()
) {
	const sent: Sent[] = [];
	const lines: string[] = [];
	const bridge = createChatBridge({
		backend: { baseUrl: "https://api.test", token: "backend-token" },
		botToken: "bot-token",
		channelId: CHAT,
		fetch: (url, init) => {
			sent.push({
				body: JSON.parse(String(init?.body)),
				path: url.replace("https://api.test/api/discord/bot", ""),
			});
			return answerOf(answers.shift() ?? {}, init?.signal);
		},
		log: (text) => lines.push(text),
		send: discord.send,
		sleep: () => Promise.resolve(),
	});
	return { bridge, discord, lines, sent };
}

const line = (id: string, text = `line ${id}`) => ({ id, line: text });
const contentOf = (call: DiscordCall | undefined) =>
	(call?.body as { content?: string } | undefined)?.content;

const written = (extra: Record<string, unknown> = {}) => ({
	author: { global_name: "Kiwi", id: USER, username: "kiwi_1" },
	channel_id: CHAT,
	content: "hello there",
	id: MESSAGE,
	type: 0,
	...extra,
});

describe("chatConfig", () => {
	test("off without a channel, a channel id only", () => {
		expect(chatConfig({})).toEqual({ channelId: null });
		expect(chatConfig({ DISCORD_CHAT_CHANNEL: ` ${CHAT} ` })).toEqual({
			channelId: CHAT,
		});
		expect("problem" in chatConfig({ DISCORD_CHAT_CHANNEL: "#irc-chat" })).toBe(
			true
		);
	});
});

describe("global chat to Discord", () => {
	test("lines that came together are one quiet message without pings", async () => {
		const { bridge, discord, sent } = setup([
			{ cursor: "c1", lines: [] },
			{ cursor: "c2", lines: [line("a"), line("b")] },
		]);
		expect(await bridge.pass()).toBe(true);
		expect(discord.calls).toEqual([]);
		await bridge.pass();
		expect(sent.map((s) => s.body)).toEqual([{}, { cursor: "c1" }]);
		expect(discord.posts()).toHaveLength(1);
		expect(discord.calls[0]).toEqual({
			body: {
				allowed_mentions: { parse: [] },
				content: "line a\nline b",
				enforce_nonce: true,
				flags: 4100,
				nonce: "a",
			},
			method: "POST",
			path: `/channels/${CHAT}/messages`,
		});
	});

	test("a line handed over twice is posted once", async () => {
		const { bridge, discord } = setup([
			{ cursor: "c1", lines: [line("a")] },
			{ cursor: "c2", lines: [line("a"), line("b")] },
		]);
		await bridge.pass();
		await bridge.pass();
		expect(discord.posts().map(contentOf)).toEqual(["line a", "line b"]);
	});

	test("a listen call gets well over the 8 seconds the API holds it", async () => {
		const { bridge } = setup([{ cursor: "c1", lines: [] }]);
		const limit = spyOn(AbortSignal, "timeout");
		try {
			await bridge.pass();
			expect(limit.mock.calls).toEqual([[20_000]]);
		} finally {
			limit.mockRestore();
		}
	});

	test("messages stay within Discord's length", () => {
		const long = "x".repeat(1200);
		expect(messagesOf([line("a", long), line("b", long), line("c")])).toEqual([
			line("a", long),
			line("b", `${long}\nline c`),
		]);
	});

	test("an outage is one log line and keeps the place", async () => {
		const { bridge, lines, sent } = setup([
			{ cursor: "c1", lines: [] },
			new Error("down"),
			new Error("down"),
			{ cursor: "c2", lines: [] },
		]);
		await bridge.pass();
		expect(await bridge.pass()).toBe(false);
		expect(await bridge.pass()).toBe(false);
		expect(await bridge.pass()).toBe(true);
		expect(sent.at(-1)?.body).toEqual({ cursor: "c1" });
		expect(lines).toEqual([
			"presence: warning: global chat: reading global chat: down",
			"presence: global chat: reading global chat: works again",
		]);
	});

	test("Discord not answering: tried again with the same nonce; a refusal is not", async () => {
		const answers = [0, 503, 200, 403];
		const discord = fakeDiscord(() => ({ status: answers.shift() ?? 200 }));
		const { bridge, lines } = setup(
			[
				{ cursor: "c1", lines: [line("a")] },
				{ cursor: "c2", lines: [line("b")] },
			],
			discord
		);
		await bridge.pass();
		expect(discord.posts().map(contentOf)).toEqual([
			"line a",
			"line a",
			"line a",
		]);
		await bridge.pass();
		expect(discord.posts()).toHaveLength(4);
		expect(lines).toEqual([
			"presence: warning: global chat: posting in Discord: Discord answered 403",
		]);
	});

	test("an outage of a minute loses no line", async () => {
		const answers = [503, 0, 502, 503, 503, 200];
		const discord = fakeDiscord(() => ({ status: answers.shift() ?? 200 }));
		const { bridge, lines } = setup(
			[{ cursor: "c1", lines: [line("a")] }],
			discord
		);
		await bridge.pass();
		expect(discord.posts()).toHaveLength(6);
		expect(lines).toEqual([]);
	});
});

describe("a restart", () => {
	/** A Discord message id, sent `ago` milliseconds ago. */
	const idFrom = (ago: number) =>
		String(BigInt(Date.now() - ago - 1_420_070_400_000) * 4_194_304n);

	test("a stop posts what it has, gives up the open call and saves the place", async () => {
		let answer: (value: DiscordAnswer) => void = () => undefined;
		const discord = fakeDiscord();
		const slow = {
			...discord,
			send: (call: DiscordCall) => {
				discord.calls.push(call);
				return new Promise<DiscordAnswer>((resolve) => {
					answer = resolve;
				});
			},
		};
		const { bridge, lines, sent } = setup(
			[{ cursor: "c1", lines: [line("a")] }],
			slow
		);
		bridge.start();
		await flush();
		expect(discord.posts().map(contentOf)).toEqual(["line a"]);
		const stopped = bridge.drain();
		await flush();
		// Discord has not answered yet, so the API hears nothing.
		expect(sent).toHaveLength(1);
		answer({ json: {}, status: 200 });
		await stopped;
		expect(sent.map((s) => s.body)).toEqual([{}, { cursor: "c1", done: true }]);
		expect(lines).toEqual([]);
	});

	test("a line Discord does not take before a stop is left for the next start", async () => {
		let answer: () => void = () => undefined;
		const answered = new Promise<void>((resolve) => {
			answer = resolve;
		});
		const discord = fakeDiscord(() => ({ status: 503 }));
		const slow = {
			...discord,
			send: async (call: DiscordCall) => {
				await answered;
				return await discord.send(call);
			},
		};
		const first = "x".repeat(1500);
		const lines = [line("a", first), line("b", "y".repeat(1500))];
		const { bridge, sent } = setup(
			[
				{ cursor: "c1", lines: [] },
				{ cursor: "c2", lines },
			],
			slow
		);
		await bridge.pass();
		bridge.start();
		await flush();
		const stopped = bridge.drain();
		answer();
		await stopped;
		expect(discord.posts().map(contentOf)).toEqual([first, first, first]);
		// The API keeps "c1", the place before both lines.
		expect(sent.map((s) => s.body)).toEqual([{}, { cursor: "c1" }]);
	});

	test("newer lines are posted when Discord has the message of before", async () => {
		// Discord took "line a" under the nonce "a", and the answer got lost.
		const discord = fakeDiscord((call) => {
			const { nonce } = call.body as { nonce?: string };
			const content = nonce === "a" ? "line a" : contentOf(call);
			return { json: { content }, status: 200 };
		});
		const { bridge } = setup(
			[{ cursor: "c1", lines: [line("a"), line("b"), line("c")] }],
			discord
		);
		await bridge.pass();
		expect(discord.posts().map(contentOf)).toEqual([
			"line a\nline b\nline c",
			"line b\nline c",
		]);
	});

	test("an open listen call does not hold a stop", async () => {
		const { bridge, lines, sent } = setup([{ cursor: "c1", lines: [] }, OPEN]);
		await bridge.pass();
		bridge.start();
		await flush();
		await bridge.drain();
		expect(sent.map((s) => s.body)).toEqual([
			{},
			{ cursor: "c1" },
			{ cursor: "c1", done: true },
		]);
		expect(lines).toEqual([]);
	});

	test("a message is handed in again while the API is away, not after a refusal", async () => {
		const { bridge, lines, sent } = setup([
			new Error("down"),
			new Response(null, { status: 502 }),
			{ result: "posted" },
			new Response(null, { status: 400 }),
		]);
		bridge.onEvent("MESSAGE_CREATE", written());
		await bridge.drain();
		expect(sent).toHaveLength(3);
		expect(lines).toEqual([]);
		bridge.onEvent("MESSAGE_CREATE", written({ id: idFrom(0) }));
		await bridge.settled();
		expect(sent).toHaveLength(4);
		expect(lines).toEqual([
			"presence: warning: global chat: sending to global chat: backend answered 400",
		]);
	});

	test("an API that is away for a minute loses no message", async () => {
		const down = Array.from({ length: 5 }, () => new Error("down"));
		const { bridge, lines, sent } = setup([...down, { result: "posted" }]);
		bridge.onEvent("MESSAGE_CREATE", written());
		await bridge.settled();
		expect(sent).toHaveLength(6);
		expect(lines).toEqual([]);
	});

	test("an API that stays away is one log line and does not hold a stop", async () => {
		const down = Array.from({ length: 20 }, () => new Error("down"));
		const { bridge, lines, sent } = setup(down);
		bridge.onEvent("MESSAGE_CREATE", written());
		await bridge.settled();
		expect(sent).toHaveLength(6);
		expect(lines).toEqual([
			"presence: warning: global chat: sending to global chat: down",
		]);
		bridge.onEvent("MESSAGE_CREATE", written({ id: idFrom(0) }));
		await bridge.drain();
		expect(sent.length).toBeLessThanOrEqual(6 + 3);
	});

	test("a new session reads what was written in the gap, oldest first and once", async () => {
		const [old, first, second] = [150_000, 60_000, 5000].map(idFrom);
		const discord = fakeDiscord(() => ({
			json: [
				written({ content: "second", id: second }),
				written({
					author: { bot: true, id: BOT, username: "titan.tf" },
					id: idFrom(10_000),
				}),
				written({ content: "first", id: first }),
				written({ content: "old", id: old }),
			],
			status: 200,
		}));
		const { bridge, sent } = setup([], discord);
		bridge.onEvent("READY", {});
		await bridge.settled();
		expect(discord.calls).toEqual([
			{ method: "GET", path: `/channels/${CHAT}/messages?limit=50` },
		]);
		const texts = () => sent.map((s) => (s.body as { text: string }).text);
		expect(texts()).toEqual(["first", "second"]);
		bridge.onEvent("READY", {});
		await bridge.settled();
		expect(texts()).toEqual(["first", "second"]);
	});

	test("the gap is read again while Discord does not answer", async () => {
		const answers = [0, 503];
		const discord = fakeDiscord(() => ({
			json: [written({ id: idFrom(5000) })],
			status: answers.shift() ?? 200,
		}));
		const { bridge, lines, sent } = setup([], discord);
		bridge.onEvent("READY", {});
		await bridge.settled();
		expect(discord.calls).toHaveLength(3);
		expect(sent).toHaveLength(1);
		expect(lines).toEqual([]);
	});

	test("says once that it may not read the channel", async () => {
		const { bridge, lines, sent } = setup(
			[],
			fakeDiscord(() => ({ status: 403 }))
		);
		bridge.onEvent("READY", {});
		await bridge.settled();
		bridge.onEvent("READY", {});
		await bridge.settled();
		expect(sent).toEqual([]);
		expect(lines).toEqual([
			"presence: warning: global chat: reading the channel: Discord answered 403",
		]);
	});
});

describe("Discord to global chat", () => {
	test("a person's message is handed in under the name the server shows", async () => {
		const { bridge, lines, sent } = setup();
		bridge.onEvent("MESSAGE_CREATE", written());
		bridge.onEvent(
			"MESSAGE_CREATE",
			written({
				content: SECRET_TEXT,
				id: "100000000000000051",
				member: { nick: "Kiwi [SG]" },
				type: 19,
			})
		);
		await bridge.settled();
		expect(sent).toEqual([
			{
				body: {
					discordId: USER,
					messageId: MESSAGE,
					name: "Kiwi",
					text: "hello there",
					username: "kiwi_1",
				},
				path: "/chat/post",
			},
			{
				body: {
					discordId: USER,
					messageId: "100000000000000051",
					name: "Kiwi [SG]",
					text: SECRET_TEXT,
					username: "kiwi_1",
				},
				path: "/chat/post",
			},
		]);
		expect(lines).toEqual([]);
	});

	test("bots, webhooks, system messages and other channels are left alone", async () => {
		const { bridge, sent } = setup();
		for (const extra of [
			{ author: { bot: true, id: BOT, username: "titan.tf" } },
			{ webhook_id: MOD },
			{ author: { id: USER, system: true, username: "Discord" } },
			{ type: 7 },
			{ channel_id: MOD },
			{ content: "" },
		]) {
			bridge.onEvent("MESSAGE_CREATE", written(extra));
		}
		bridge.onEvent("MESSAGE_UPDATE", written());
		await bridge.settled();
		expect(sent).toEqual([]);
	});

	test("names instead of ids, words instead of files", () => {
		expect(
			plainMessage({
				attachments: [{ content_type: "image/png" }, { filename: "a.dem" }],
				content: `hi <@${MOD}> <@!${USER}>\n<@&${MOD}> in <#${CHAT}> <a:pog:${BOT}> <t:1766253600:R>`,
				mentions: [{ global_name: "Mod", id: MOD, username: "mod" }],
			})
		).toBe("hi @Mod @member @role in #channel :pog: [image] [file]");
	});

	test("deleted messages leave global chat", async () => {
		const { bridge, sent } = setup();
		bridge.onEvent("MESSAGE_DELETE", { channel_id: CHAT, id: MESSAGE });
		bridge.onEvent("MESSAGE_DELETE", { channel_id: MOD, id: MESSAGE });
		bridge.onEvent("MESSAGE_DELETE_BULK", {
			channel_id: CHAT,
			ids: [MESSAGE, USER],
		});
		await bridge.settled();
		expect(sent).toEqual([
			{ body: { messageIds: [MESSAGE] }, path: "/chat/delete" },
			{ body: { messageIds: [MESSAGE, USER] }, path: "/chat/delete" },
		]);
	});

	test("asks for message texts and says so when Discord refuses them", () => {
		const { bridge, lines } = setup();
		expect(bridge.intents).toEqual([
			Intent.GuildMessages,
			Intent.MessageContent,
		]);
		bridge.onIntentsRefused([Intent.MessageContent]);
		expect(lines).toHaveLength(1);
		expect(lines[0]).toContain("Message Content");
	});
});
