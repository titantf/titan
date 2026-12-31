// What the presence service still does when it is told to stop (src/drain.ts
// and the drain of each part; the chat bridge's is in chat-bridge.test.ts).
import { describe, expect, test } from "bun:test";

import { createCommunity } from "../src/community";
import {
	type DiscordAnswer,
	type DiscordCall,
	trackSend,
} from "../src/discord-queue";
import { drainAll } from "../src/drain";
import { createGuildFeatures } from "../src/guild-features";
import { STAR } from "../src/starboard";
import {
	BOT,
	CHAT,
	fakeDiscord,
	flush,
	GUILD,
	MEMBERS,
	MOD,
	openServer,
	STARS,
	USER,
} from "./guild-fixtures";

const never = () => new Promise<void>(() => undefined);

describe("drainAll", () => {
	test("waits for every part, also when one fails", async () => {
		const done: string[] = [];
		const all = await drainAll([
			() => Promise.reject(new Error("failed")),
			async () => {
				await flush();
				done.push("slow");
			},
		]);
		expect(all).toBe(true);
		expect(done).toEqual(["slow"]);
	});

	test("stops waiting after its time", async () => {
		expect(await drainAll([never], 10)).toBe(false);
	});
});

test("trackSend waits for the calls that follow from an answer", async () => {
	const answers: ((answer: DiscordAnswer) => void)[] = [];
	const { idle, send } = trackSend(
		() => new Promise((resolve) => answers.push(resolve))
	);
	const call: DiscordCall = { method: "GET", path: "/x" };
	const state = { idle: false };
	send(call).then(() => send(call));
	const waiting = idle().then(() => {
		state.idle = true;
	});
	answers[0]?.({ json: null, status: 200 });
	await flush();
	await flush();
	expect(answers).toHaveLength(2);
	expect(state.idle).toBe(false);
	answers[1]?.({ json: null, status: 200 });
	await waiting;
	expect(state.idle).toBe(true);
});

test("the community part hands in the activity of the running slot", async () => {
	const sent: { body: { users: string[] }; url: string }[] = [];
	const community = createCommunity(
		{ activity: true, guildId: GUILD, roles: false },
		{
			backend: { baseUrl: "https://api.test", token: "backend-token" },
			botToken: "bot-token",
			fetch: (url, init) => {
				sent.push({ body: JSON.parse(String(init?.body)), url });
				return Promise.resolve(Response.json({ enabled: true }));
			},
			log: () => undefined,
		}
	);
	community.start();
	for (const id of [USER, MOD]) {
		community.onEvent?.("MESSAGE_CREATE", {
			author: { id },
			channel_id: CHAT,
			guild_id: GUILD,
			type: 0,
		});
	}
	await community.drain();
	expect(sent).toHaveLength(1);
	expect(sent[0]?.url).toBe("https://api.test/api/discord/bot/activity");
	expect(sent[0]?.body.users).toEqual([USER, MOD]);
});

test("a log post Discord did not take yet is tried again first", async () => {
	const statuses = [503, 200];
	const discord = fakeDiscord(() => ({
		json: { id: "200000000000000099" },
		status: statuses.shift() ?? 200,
	}));
	const features = createGuildFeatures(
		{
			guildId: GUILD,
			honeypot: null,
			members: MEMBERS,
			messages: null,
			moderation: null,
			starboard: null,
		},
		{ log: () => undefined, send: discord.send, token: "unused" }
	);
	features.onEvent("GUILD_MEMBER_ADD", {
		guild_id: GUILD,
		user: { id: USER, username: "pyro" },
	});
	await features.drain();
	expect(discord.posts()).toHaveLength(2);
});

test("a starred message that still waits is read and posted", async () => {
	const message = "200000000000000001";
	const discord = fakeDiscord((call) => {
		if (call.method !== "GET") {
			return { json: { id: "200000000000000099" }, status: 200 };
		}
		if (call.path.startsWith(`/channels/${STARS}/`)) {
			return { json: [], status: 200 };
		}
		return (
			openServer(call) ?? {
				json: {
					author: { id: USER, username: "pyro" },
					content: "a great play",
					id: message,
					reactions: [{ count: 3, emoji: { id: null, name: STAR } }],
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
			log: () => undefined,
			send: discord.send,
			// The delay before the read never ends by itself here.
			setTimeout: () => 0 as unknown as ReturnType<typeof setTimeout>,
			token: "unused",
		}
	);
	features.onEvent("READY", { user: { id: BOT } });
	features.onEvent("MESSAGE_REACTION_ADD", {
		channel_id: CHAT,
		emoji: { id: null, name: STAR },
		guild_id: GUILD,
		message_id: message,
		user_id: USER,
	});
	expect(discord.calls).toEqual([]);
	await features.drain();
	expect(discord.posts().map((call) => call.path)).toEqual([
		`/channels/${STARS}/messages`,
	]);
});
