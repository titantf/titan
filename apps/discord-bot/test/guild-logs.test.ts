import { describe, expect, test } from "bun:test";

import {
	createGuildFeatures,
	featureIntents,
	type GuildFeaturesConfig,
	guildFeaturesConfig,
} from "../src/guild-features";
import {
	AuditAction,
	createGuildLogs,
	MAX_CACHED,
	MAX_CACHED_TEXT,
	moderationEntry,
} from "../src/guild-logs";
import { Intent } from "../src/intents";
import {
	BOT,
	CHAT,
	embedOf,
	fakeDiscord,
	flush,
	GUILD,
	HONEYPOT,
	MEMBERS,
	MESSAGES,
	MOD,
	MODERATION,
	SECRET_TEXT,
	STARS,
	USER,
} from "./guild-fixtures";

const allOn: GuildFeaturesConfig = {
	guildId: GUILD,
	honeypot: null,
	members: MEMBERS,
	messages: MESSAGES,
	moderation: MODERATION,
	starboard: null,
};

function setup(config: Partial<GuildFeaturesConfig> = {}) {
	const discord = fakeDiscord();
	const logs: string[] = [];
	const features = createGuildFeatures(
		{ ...allOn, ...config },
		{ log: (line) => logs.push(line), send: discord.send, token: "unused" }
	);
	features.onEvent("READY", { user: { id: BOT } });
	return { discord, features, logs };
}

const message = (id: string, content: string, extra: object = {}) => ({
	author: { global_name: "Pyro Main", id: USER },
	channel_id: CHAT,
	content,
	guild_id: GUILD,
	id,
	type: 0,
	...extra,
});

describe("settings", () => {
	test("all off when no channel is set", () => {
		expect(guildFeaturesConfig({})).toEqual({ config: null, problems: [] });
	});

	test("a channel needs the community server's id", () => {
		const { config, problems } = guildFeaturesConfig({
			DISCORD_LOG_MEMBERS_CHANNEL: MEMBERS,
		});
		expect(config).toBeNull();
		expect(problems[0]).toContain("DISCORD_COMMUNITY_GUILD_ID");
	});

	test("a wrong channel turns only its own job off", () => {
		const { config, problems } = guildFeaturesConfig({
			DISCORD_COMMUNITY_GUILD_ID: GUILD,
			DISCORD_LOG_MEMBERS_CHANNEL: "general",
			DISCORD_STARBOARD_CHANNEL: STARS,
		});
		expect(config?.members).toBeNull();
		expect(config?.starboard).toEqual({ channelId: STARS, min: 3 });
		expect(problems).toHaveLength(1);
		expect(problems[0]).not.toContain("general");
	});

	test("starboard minimum: default 3, a wrong value falls back", () => {
		const env = {
			DISCORD_COMMUNITY_GUILD_ID: GUILD,
			DISCORD_STARBOARD_CHANNEL: STARS,
		};
		expect(
			guildFeaturesConfig({ ...env, DISCORD_STARBOARD_MIN: "5" }).config
				?.starboard?.min
		).toBe(5);
		const wrong = guildFeaturesConfig({ ...env, DISCORD_STARBOARD_MIN: "0" });
		expect(wrong.config?.starboard?.min).toBe(3);
		expect(wrong.problems).toHaveLength(1);
	});

	test("asks only the intents of the jobs that are on", () => {
		const none = { ...allOn, members: null, messages: null, moderation: null };
		expect(featureIntents({ ...none, moderation: MODERATION })).toEqual([
			Intent.GuildModeration,
		]);
		expect(featureIntents({ ...none, honeypot: HONEYPOT })).toEqual([
			Intent.GuildMessages,
		]);
		expect(
			featureIntents({ ...none, starboard: { channelId: STARS, min: 3 } })
		).toEqual([Intent.GuildMessageReactions, Intent.GuildMessages]);
		expect(featureIntents(allOn).sort((a, b) => a - b)).toEqual([
			Intent.GuildMembers,
			Intent.GuildModeration,
			Intent.GuildMessages,
			Intent.MessageContent,
		]);
	});
});

describe("member log", () => {
	test("posts joins and leaves, mentioning nobody", async () => {
		const { discord, features } = setup();
		const user = { avatar: "abc", id: USER, username: "pyro" };
		features.onEvent("GUILD_MEMBER_ADD", { guild_id: GUILD, user });
		features.onEvent("GUILD_MEMBER_REMOVE", { guild_id: GUILD, user });
		features.onEvent("GUILD_MEMBER_ADD", { guild_id: "1".repeat(18), user });
		await flush();
		const posts = discord.posts();
		expect(posts.map((c) => c.path)).toEqual([
			`/channels/${MEMBERS}/messages`,
			`/channels/${MEMBERS}/messages`,
		]);
		expect(embedOf(posts[0]).title).toBe("Member joined");
		expect(embedOf(posts[1]).title).toBe("Member left");
		expect(String(embedOf(posts[0]).description)).toContain(`<@${USER}>`);
		expect(
			(posts[0]?.body as { allowed_mentions?: unknown } | undefined)
				?.allowed_mentions
		).toEqual({ parse: [] });
	});
});

describe("message log", () => {
	test("an edit shows the text before and after", async () => {
		const { discord, features, logs } = setup();
		features.onEvent("MESSAGE_CREATE", message("200000000000000001", "hello"));
		features.onEvent(
			"MESSAGE_UPDATE",
			message("200000000000000001", SECRET_TEXT, {
				edited_timestamp: "2026-12-22T00:00:00Z",
			})
		);
		await flush();
		const embed = embedOf(discord.posts()[0]);
		expect(embed.title).toBe("Message edited");
		expect(embed.fields).toEqual([
			{ name: "Before", value: "hello" },
			{ name: "After", value: SECRET_TEXT },
		]);
		expect(logs.join("\n")).not.toContain(SECRET_TEXT);
		expect(logs.join("\n")).not.toContain(USER);
	});

	test("an edit far into a long message is logged with the new words", async () => {
		const { discord, features } = setup();
		const long = "a".repeat(1500);
		const edit = (content: string) =>
			features.onEvent(
				"MESSAGE_UPDATE",
				message("200000000000000001", content, { edited_timestamp: "x" })
			);
		features.onEvent("MESSAGE_CREATE", message("200000000000000001", long));
		edit(`${long} ${SECRET_TEXT}`);
		await flush();
		expect(embedOf(discord.posts()[0]).fields).toEqual([
			{ name: "Before", value: `…${"a".repeat(100)}` },
			{ name: "After", value: `…${"a".repeat(100)} ${SECRET_TEXT}` },
		]);
		edit(`${long} ${SECRET_TEXT}`);
		await flush();
		expect(discord.posts()).toHaveLength(1);
	});

	test("a change at the start does not hide one at the end", async () => {
		const { discord, features } = setup();
		const middle = "a".repeat(3900);
		features.onEvent(
			"MESSAGE_CREATE",
			message("200000000000000001", `one ${middle}`)
		);
		features.onEvent(
			"MESSAGE_UPDATE",
			message("200000000000000001", `two ${middle} ${SECRET_TEXT}`, {
				edited_timestamp: "x",
			})
		);
		await flush();
		const fields = embedOf(discord.posts()[0]).fields as { value: string }[];
		expect(fields.every((f) => f.value.length <= 1024)).toBe(true);
		const after = fields.slice(1).map((f) => f.value);
		expect(after.join("")).toBe(`two ${middle} ${SECRET_TEXT}`);
	});

	test("a link preview (no edited_timestamp) or the same text is not an edit", async () => {
		const { discord, features } = setup();
		features.onEvent("MESSAGE_CREATE", message("200000000000000001", "hello"));
		features.onEvent("MESSAGE_UPDATE", message("200000000000000001", "hello"));
		features.onEvent(
			"MESSAGE_UPDATE",
			message("200000000000000001", "hello", { edited_timestamp: "x" })
		);
		await flush();
		expect(discord.posts()).toEqual([]);
	});

	test("an unknown message counts as edited only when that was just now", async () => {
		const { discord, features } = setup();
		const update = (id: string, content: string, edited: number) =>
			features.onEvent(
				"MESSAGE_UPDATE",
				message(id, content, {
					edited_timestamp: new Date(edited).toISOString(),
				})
			);
		// Discord refreshed the picture of a message edited long ago.
		update("200000000000000001", "old", Date.now() - 86_400_000);
		await flush();
		expect(discord.posts()).toEqual([]);
		update("200000000000000002", "new", Date.now());
		await flush();
		expect(JSON.stringify(embedOf(discord.posts()[0]).fields)).toContain(
			"Not in memory"
		);
		// The refreshed one is known now: a real edit shows what it was.
		update("200000000000000001", "changed", Date.now());
		await flush();
		expect(embedOf(discord.posts()[1]).fields).toEqual([
			{ name: "Before", value: "old" },
			{ name: "After", value: "changed" },
		]);
	});

	test("a delete shows the text from memory; bots and unknown messages are skipped", async () => {
		const { discord, features } = setup();
		features.onEvent(
			"MESSAGE_CREATE",
			message("200000000000000001", SECRET_TEXT)
		);
		features.onEvent(
			"MESSAGE_CREATE",
			message("200000000000000002", "beep", {
				author: { bot: true, id: BOT },
			})
		);
		for (const id of [
			"200000000000000001",
			"200000000000000002",
			"200000000000000003",
		]) {
			features.onEvent("MESSAGE_DELETE", {
				channel_id: CHAT,
				guild_id: GUILD,
				id,
			});
		}
		await flush();
		const posts = discord.posts();
		expect(posts).toHaveLength(1);
		expect(embedOf(posts[0]).fields).toEqual([
			{ name: "Text", value: SECRET_TEXT },
		]);
	});

	test("the log channels themselves are not logged", async () => {
		const { discord, features } = setup();
		const inLog = { channel_id: MESSAGES };
		features.onEvent(
			"MESSAGE_CREATE",
			message("200000000000000001", "x", inLog)
		);
		features.onEvent("MESSAGE_DELETE", {
			channel_id: MESSAGES,
			guild_id: GUILD,
			id: "200000000000000001",
		});
		await flush();
		expect(discord.posts()).toEqual([]);
	});

	test("a bulk delete is one post", async () => {
		const { discord, features } = setup();
		features.onEvent("MESSAGE_CREATE", message("200000000000000001", "one"));
		features.onEvent("MESSAGE_CREATE", message("200000000000000002", "two"));
		features.onEvent("MESSAGE_DELETE_BULK", {
			channel_id: CHAT,
			guild_id: GUILD,
			ids: ["200000000000000001", "200000000000000002", "200000000000000003"],
		});
		await flush();
		const posts = discord.posts();
		expect(posts).toHaveLength(1);
		expect(String(embedOf(posts[0]).description)).toContain(
			"3 messages deleted"
		);
	});

	test("the memory is bounded", async () => {
		const posted: string[] = [];
		const logs = createGuildLogs(
			{
				exclude: new Set(),
				guildId: GUILD,
				members: null,
				messages: MESSAGES,
				moderation: null,
			},
			{
				botId: () => BOT,
				honeypotReason: "Honeypot",
				post: (what) => {
					posted.push(what);
					return Promise.resolve(null);
				},
			}
		);
		const first = 300_000_000_000_000_000n;
		for (let i = 0; i < MAX_CACHED + 50; i += 1) {
			logs.onEvent("MESSAGE_CREATE", message(String(first + BigInt(i)), "x"));
		}
		expect(logs.cached).toBe(MAX_CACHED);
		// The first message fell out, so its delete posts nothing.
		logs.onEvent("MESSAGE_DELETE", {
			channel_id: CHAT,
			guild_id: GUILD,
			id: String(first),
		});
		await flush();
		expect(posted).toEqual([]);
		// Long messages count by their length too.
		const long = "x".repeat(4000);
		for (let i = 0; i < MAX_CACHED; i += 1) {
			logs.onEvent("MESSAGE_CREATE", message(String(first + BigInt(i)), long));
		}
		expect(logs.cached).toBe(Math.floor(MAX_CACHED_TEXT / 4000));
	});
});

describe("moderation log", () => {
	const entry = (action: number, extra: object = {}) => ({
		action_type: action,
		guild_id: GUILD,
		id: "400000000000000001",
		reason: "spam",
		target_id: USER,
		user_id: MOD,
		...extra,
	});

	test("bans, unbans, kicks and timeouts", () => {
		expect(moderationEntry(entry(AuditAction.ban))?.title).toBe(
			"Member banned"
		);
		expect(moderationEntry(entry(AuditAction.unban))?.title).toBe(
			"Member unbanned"
		);
		expect(moderationEntry(entry(AuditAction.kick))?.title).toBe(
			"Member kicked"
		);
		const timeout = moderationEntry(
			entry(AuditAction.memberUpdate, {
				changes: [
					{
						key: "communication_disabled_until",
						new_value: "2026-12-23T00:00:00.000Z",
					},
				],
			})
		);
		expect(timeout?.title).toBe("Member timed out");
		expect(timeout?.until).toBe(Date.parse("2026-12-23T00:00:00Z") / 1000);
		expect(
			moderationEntry(
				entry(AuditAction.memberUpdate, {
					changes: [{ key: "communication_disabled_until", old_value: "x" }],
				})
			)?.title
		).toBe("Timeout removed");
		expect(
			moderationEntry(
				entry(AuditAction.memberUpdate, { changes: [{ key: "nick" }] })
			)
		).toBeNull();
		expect(moderationEntry(entry(72))).toBeNull();
	});

	test("posts who, whom and why", async () => {
		const { discord, features } = setup();
		features.onEvent("GUILD_AUDIT_LOG_ENTRY_CREATE", entry(AuditAction.ban));
		await flush();
		const [post] = discord.posts();
		expect(post?.path).toBe(`/channels/${MODERATION}/messages`);
		expect(embedOf(post).fields).toEqual([
			{ inline: true, name: "Member", value: `<@${USER}>` },
			{ inline: true, name: "By", value: `<@${MOD}>` },
			{ name: "Reason", value: "spam" },
		]);
	});
});

describe("privileged intents refused", () => {
	test("turns off the member and message logs and says so", async () => {
		const { discord, features, logs } = setup();
		features.onIntentsRefused([Intent.GuildMembers, Intent.MessageContent]);
		expect(logs.at(-1)).toContain("member log");
		expect(logs.at(-1)).toContain("message log");
		features.onEvent("GUILD_MEMBER_ADD", {
			guild_id: GUILD,
			user: { id: USER, username: "pyro" },
		});
		features.onEvent("MESSAGE_CREATE", message("200000000000000001", "x"));
		features.onEvent(
			"MESSAGE_UPDATE",
			message("200000000000000001", "", { edited_timestamp: "x" })
		);
		features.onEvent("GUILD_AUDIT_LOG_ENTRY_CREATE", {
			action_type: AuditAction.kick,
			guild_id: GUILD,
			target_id: USER,
			user_id: MOD,
		});
		await flush();
		expect(discord.posts().map((c) => c.path)).toEqual([
			`/channels/${MODERATION}/messages`,
		]);
	});
});
