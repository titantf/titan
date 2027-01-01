import { describe, expect, test } from "bun:test";

import type { DiscordCall } from "../src/discord-queue";
import { createGuildFeatures } from "../src/guild-features";
import { AuditAction, createPoster } from "../src/guild-logs";
import { DELETE_SECONDS, HONEYPOT_REASON } from "../src/honeypot";
import { createStarboard, STAR, starCount, starPost } from "../src/starboard";
import {
	BOT,
	CHAT,
	embedOf,
	fakeDiscord,
	flush,
	GUILD,
	HONEYPOT,
	MOD,
	MODERATION,
	openServer,
	SECRET_TEXT,
	STARS,
	USER,
} from "./guild-fixtures";

const MESSAGE = "200000000000000001";
const POST = "200000000000000099";

function starboard(
	stars: () => number,
	own: unknown[] = [],
	patchStatus = 200,
	server: (call: DiscordCall) => ReturnType<typeof openServer> = openServer
) {
	const timers: (() => void)[] = [];
	const logs: string[] = [];
	const discord = fakeDiscord((call: DiscordCall) => {
		if (call.method === "GET" && call.path.startsWith(`/channels/${STARS}/`)) {
			return { json: own, status: 200 };
		}
		const access = server(call);
		if (access) {
			return access;
		}
		if (call.method === "GET") {
			return {
				json: {
					author: { id: USER, username: "pyro" },
					content: "a great play",
					id: MESSAGE,
					reactions: [
						{ count: 9, emoji: { id: "300000000000000001", name: "pog" } },
						{ count: stars(), emoji: { id: null, name: STAR } },
					],
				},
				status: 200,
			};
		}
		return {
			json: { id: POST },
			status: call.method === "PATCH" ? patchStatus : 200,
		};
	});
	const board = createStarboard({
		botId: () => BOT,
		channelId: STARS,
		exclude: new Set([HONEYPOT]),
		guildId: GUILD,
		log: (line) => logs.push(line),
		min: 3,
		post: createPoster(discord.send, (line) => logs.push(line)),
		send: discord.send,
		setTimeout: (fn) => {
			timers.push(fn);
			return 0 as unknown as ReturnType<typeof setTimeout>;
		},
	});
	const react = (extra: object = {}) =>
		board.onEvent("MESSAGE_REACTION_ADD", {
			channel_id: CHAT,
			emoji: { id: null, name: STAR },
			guild_id: GUILD,
			message_id: MESSAGE,
			user_id: USER,
			...extra,
		});
	/** Runs the waiting reads and their posts. */
	const settle = async () => {
		for (const fn of timers.splice(0)) {
			fn();
		}
		await flush();
		await board.settled();
	};
	const writes = () => discord.calls.filter((c) => c.method !== "GET");
	return { discord, logs, react, settle, writes };
}

const THREAD_PARENT = "100000000000000016";
const STAFF_ROLE = "500000000000000003";
const MEMBER_ROLE = "500000000000000004";
const MUTED_ROLE = "500000000000000005";
const VIEW = "1024";

const rule = (id: string, view: boolean, type = 0) => ({
	allow: view ? VIEW : "0",
	deny: view ? "0" : VIEW,
	id,
	type,
});
const staffOnly = [rule(GUILD, false), rule(STAFF_ROLE, true)];

/** The starboard's posts for a starred message in CHAT on this server. */
async function postsOn(
	channels: Record<string, object>,
	{ everyone = VIEW, status = 200 } = {}
) {
	const s = starboard(
		() => 3,
		[],
		200,
		(call) => {
			const answer = openServer(call);
			if (!answer) {
				return null;
			}
			if (call.path.startsWith("/guilds/")) {
				const roles = [
					{ id: GUILD, permissions: everyone },
					{ id: STAFF_ROLE, permissions: "0" },
					{ id: MEMBER_ROLE, permissions: VIEW },
					{ id: MUTED_ROLE, permissions: "0" },
				];
				return { json: { roles }, status };
			}
			const id = call.path.slice("/channels/".length);
			return { ...answer, json: { ...answer.json, ...channels[id] } };
		}
	);
	s.react();
	await s.settle();
	return s.writes().length;
}

describe("starboard: who can see the channel", () => {
	test("an open channel is posted, also where members need a role to see anything", async () => {
		expect(await postsOn({})).toBe(1);
		expect(await postsOn({}, { everyone: "0" })).toBe(1);
	});

	test("a staff channel is not posted, unless the starboard is for the same staff", async () => {
		const staff = { permission_overwrites: staffOnly };
		expect(await postsOn({ [CHAT]: staff })).toBe(0);
		expect(await postsOn({ [CHAT]: staff, [STARS]: staff })).toBe(1);
	});

	test("one role or member that sees only the starboard is enough to not post", async () => {
		const closedTo = (id: string, type?: number) => ({
			[CHAT]: { permission_overwrites: [rule(id, false, type)] },
		});
		expect(await postsOn(closedTo(MUTED_ROLE))).toBe(0);
		expect(await postsOn(closedTo(USER, 1))).toBe(0);
		// The bot itself does not count.
		expect(await postsOn(closedTo(BOT, 1))).toBe(1);
	});

	test("a thread counts as its channel, a private thread is never posted", async () => {
		const thread = { parent_id: THREAD_PARENT, type: 11 };
		expect(await postsOn({ [CHAT]: thread })).toBe(1);
		expect(
			await postsOn({
				[CHAT]: thread,
				[THREAD_PARENT]: { permission_overwrites: staffOnly },
			})
		).toBe(0);
		expect(await postsOn({ [CHAT]: { ...thread, type: 12 } })).toBe(0);
	});

	test("an age-restricted channel is not posted, unless the starboard is one too", async () => {
		const adult = { nsfw: true };
		const thread = { parent_id: THREAD_PARENT, type: 11 };
		expect(await postsOn({ [CHAT]: adult })).toBe(0);
		expect(await postsOn({ [CHAT]: thread, [THREAD_PARENT]: adult })).toBe(0);
		expect(await postsOn({ [CHAT]: adult, [STARS]: adult })).toBe(1);
		expect(await postsOn({ [STARS]: adult })).toBe(1);
	});

	test("nothing is posted when Discord does not say who can see it", async () => {
		expect(await postsOn({}, { status: 403 })).toBe(0);
		expect(
			await postsOn({ [CHAT]: { permission_overwrites: undefined } })
		).toBe(0);
		expect(await postsOn({ [CHAT]: { type: 11 } })).toBe(0);
	});
});

describe("starboard", () => {
	test("counts only the plain star", () => {
		expect(
			starCount({
				reactions: [
					{ count: 4, emoji: { id: null, name: STAR } },
					{ count: 7, emoji: { id: "1", name: "pog" } },
				],
			})
		).toBe(4);
		expect(starCount({})).toBe(0);
	});

	test("reaching the minimum posts once; a burst is read once", async () => {
		const s = starboard(() => 3);
		s.react();
		s.react();
		s.react();
		await s.settle();
		const reads = s.discord.calls.filter((c) => c.path.endsWith(MESSAGE));
		expect(reads).toHaveLength(1);
		expect(s.writes().map((c) => `${c.method} ${c.path}`)).toEqual([
			`POST /channels/${STARS}/messages`,
		]);
		const body = s.writes()[0]?.body as { content: string };
		expect(body.content).toBe(`${STAR} **3** · <#${CHAT}>`);
		expect(embedOf(s.writes()[0]).footer).toEqual({ text: MESSAGE });
	});

	test("shows the first picture that is not marked as a spoiler", () => {
		const picture = (filename: string, flags?: number) => ({
			content_type: "image/png",
			filename,
			flags,
			url: `https://cdn.example.com/${filename}`,
		});
		const imageOf = (...attachments: object[]) =>
			starPost(GUILD, CHAT, MESSAGE, { attachments }, 3).embeds[0]?.image;
		const named = picture("SPOILER_ending.png");
		const flagged = picture("ending.png", 8);
		expect(imageOf(named)).toBeUndefined();
		expect(imageOf(flagged)).toBeUndefined();
		expect(imageOf(named, flagged, picture("shot.png", 4))).toEqual({
			url: "https://cdn.example.com/shot.png",
		});
	});

	test("below the minimum nothing is posted", async () => {
		const s = starboard(() => 2);
		s.react();
		await s.settle();
		expect(s.writes()).toEqual([]);
	});

	test("a new count edits the same post", async () => {
		let stars = 3;
		const s = starboard(() => stars);
		s.react();
		await s.settle();
		stars = 5;
		s.react();
		await s.settle();
		stars = 5;
		s.react({ user_id: MOD });
		await s.settle();
		expect(s.writes().map((c) => `${c.method} ${c.path}`)).toEqual([
			`POST /channels/${STARS}/messages`,
			`PATCH /channels/${STARS}/messages/${POST}`,
		]);
	});

	test("after a restart its own earlier post is edited, not posted again", async () => {
		const own = [
			{
				author: { id: BOT },
				embeds: [{ footer: { text: MESSAGE } }],
				id: POST,
			},
		];
		const s = starboard(() => 4, own);
		s.react();
		await s.settle();
		expect(s.writes().map((c) => c.method)).toEqual(["PATCH"]);
	});

	test("a post staff deleted is not posted again", async () => {
		let stars = 3;
		const s = starboard(() => stars, [], 404);
		s.react();
		await s.settle();
		stars = 4;
		s.react();
		await s.settle();
		stars = 6;
		s.react();
		await s.settle();
		expect(s.writes().map((c) => c.method)).toEqual(["POST", "PATCH"]);
	});

	test("other emoji, the starboard channel and other servers are ignored", async () => {
		const s = starboard(() => 9);
		s.react({ emoji: { id: null, name: "🔥" } });
		s.react({ channel_id: STARS });
		s.react({ channel_id: HONEYPOT });
		s.react({ guild_id: "1".repeat(18) });
		await s.settle();
		expect(s.discord.calls).toEqual([]);
	});
});

function honeypot(
	guildRoles: unknown[],
	guildStatus = 200,
	banStatus = () => 204
) {
	const logs: string[] = [];
	const discord = fakeDiscord((call) => {
		if (call.method === "GET") {
			return {
				json: { owner_id: MOD, roles: guildRoles },
				status: guildStatus,
			};
		}
		return {
			json: { id: POST },
			status: call.method === "PUT" ? banStatus() : 200,
		};
	});
	const features = createGuildFeatures(
		{
			guildId: GUILD,
			honeypot: HONEYPOT,
			members: null,
			messages: null,
			moderation: MODERATION,
			starboard: null,
		},
		{ log: (line) => logs.push(line), send: discord.send, token: "unused" }
	);
	features.onEvent("READY", { user: { id: BOT } });
	const write = async (author: object, memberRoles: string[] = []) => {
		features.onEvent("MESSAGE_CREATE", {
			author,
			channel_id: HONEYPOT,
			content: SECRET_TEXT,
			guild_id: GUILD,
			id: "200000000000000005",
			member: { roles: memberRoles },
			type: 0,
		});
		await flush();
		await features.settled();
	};
	const writes = () => discord.calls.filter((c) => c.method !== "GET");
	return { discord, features, logs, write, writes };
}

const MOD_ROLE = "500000000000000001";
const FAN_ROLE = "500000000000000002";
const roles = [
	{ id: GUILD, permissions: "1024" },
	{ id: MOD_ROLE, permissions: "4" },
	{ id: FAN_ROLE, permissions: "2048" },
];

describe("honeypot", () => {
	test("a member who writes there is deleted, banned and logged", async () => {
		const h = honeypot(roles);
		await h.write({ id: USER, username: "spam" }, [FAN_ROLE]);
		const [remove, ban, post] = h.writes();
		expect(`${remove?.method} ${remove?.path}`).toBe(
			`DELETE /channels/${HONEYPOT}/messages/200000000000000005`
		);
		expect(`${ban?.method} ${ban?.path}`).toBe(
			`PUT /guilds/${GUILD}/bans/${USER}`
		);
		expect(ban?.body).toEqual({ delete_message_seconds: DELETE_SECONDS });
		expect(ban?.reason).toBe(HONEYPOT_REASON);
		expect(post?.path).toBe(`/channels/${MODERATION}/messages`);
		expect(embedOf(post).title).toBe("Honeypot ban");
		const logged = h.logs.join("\n");
		expect(logged).toContain("honeypot: banned a member");
		expect(logged).not.toContain(USER);
		expect(logged).not.toContain(SECRET_TEXT);
	});

	test("a ban that failed is tried again at the next message, and told once", async () => {
		let status = 403;
		const h = honeypot(roles, 200, () => status);
		const spam = { id: USER, username: "spam" };
		await h.write(spam);
		await h.write(spam);
		status = 204;
		await h.write(spam);
		await h.write(spam);
		const bans = h.writes().filter((c) => c.method === "PUT");
		expect(bans).toHaveLength(3);
		expect(h.discord.posts().map((c) => embedOf(c).title)).toEqual([
			"Honeypot ban failed",
			"Honeypot ban",
		]);
	});

	test("its own ban in the audit log is not posted twice", async () => {
		const h = honeypot(roles);
		h.features.onEvent("GUILD_AUDIT_LOG_ENTRY_CREATE", {
			action_type: AuditAction.ban,
			guild_id: GUILD,
			reason: HONEYPOT_REASON,
			target_id: USER,
			user_id: BOT,
		});
		await flush();
		expect(h.writes()).toEqual([]);
	});

	test("staff, the owner and bots are left alone", async () => {
		const h = honeypot(roles);
		await h.write({ id: USER, username: "mod" }, [MOD_ROLE]);
		await h.write({ id: MOD, username: "owner" });
		await h.write({ bot: true, id: USER, username: "bot" });
		expect(h.writes()).toEqual([]);
	});

	test("nothing is done when the roles cannot be read", async () => {
		const h = honeypot(roles, 403);
		await h.write({ id: USER, username: "spam" });
		expect(h.writes()).toEqual([]);
		expect(h.logs.join("\n")).toContain("nothing done");
	});
});
