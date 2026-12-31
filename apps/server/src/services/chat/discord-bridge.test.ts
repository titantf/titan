// Global chat to and from the Discord chat channel (titantf/titan#194), through
// the bot's API (routes/discord-chat.ts): who a Discord member is in chat, what
// is stored and what is refused, and which lines go to Discord.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";

import { SERVER_TEST_DB_URL } from "../../testing/db";
import {
	bootBotApi,
	type CallOptions,
	ID,
	sha256,
	TOKEN_HASHES,
} from "../discord-bot/test-helpers";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.DISCORD_BOT_API_TOKEN_SHA256 = TOKEN_HASHES;

const {
	AccountModel,
	BanModel,
	ChatMessageModel,
	DiscordChatPlaceModel,
	GLOBAL_CHAT_CHANNEL,
	RateLimitModel,
} = await import("@hype/db");
const { authorOfRow, loadAuthors } = await import("./authors");
const { stopChatFeed } = await import("./live/feed");
const { markNetworkGag } = await import("./network-gags");
const { discordLineId, listenForDiscord, plainLine } = await import(
	"./discord-bridge"
);
const { call, eventFor, steamIds, userIds } = await bootBotApi();

afterAll(() => stopChatFeed());

beforeEach(async () => {
	await Promise.all([
		BanModel.deleteMany({}),
		ChatMessageModel.deleteMany({}),
		DiscordChatPlaceModel.deleteMany({}),
		RateLimitModel.deleteMany({}),
	]);
});

const DISCORD_EPOCH = 1_420_070_400_000;
let seq = 0;
/** A Discord message id, sent `ago` milliseconds ago. */
const messageId = (ago = 0): string => {
	seq += 1;
	const at = BigInt(Date.now() - ago - DISCORD_EPOCH);
	return String(at * 4_194_304n + BigInt(seq));
};

/** What a member writes in the channel; the answer's `result`. */
const say = async (
	discordId: string,
	text: string,
	extra: {
		id?: string;
		name?: string;
		requestId?: string;
		username?: string;
	} = {}
) => {
	const options: CallOptions = {
		body: {
			discordId,
			messageId: extra.id ?? messageId(),
			name: extra.name ?? "Kiwi [SG]",
			text,
			username: extra.username,
		},
		method: "POST",
		requestId: extra.requestId,
	};
	const { body, status } = await call("/chat/post", options);
	expect(status).toBe(200);
	return body.result;
};

const stored = () => ChatMessageModel.find({}).sort({ _id: 1 }).lean();

/** A line of global chat, as a game server or the website stores it. */
const globalLine = (extra: Record<string, unknown>) =>
	ChatMessageModel.create({
		channel: GLOBAL_CHAT_CHANNEL,
		global: true,
		message: "hello",
		steamId: steamIds.Bravo,
		web: true,
		...extra,
	});

describe("plainLine", () => {
	test("one line without colour codes", () => {
		expect(plainLine("\u0007FF0000red\u0001 \n and \u000812345678x", 50)).toBe(
			"red and x"
		);
		expect(plainLine("  \u0003 ", 50)).toBe("");
		expect(plainLine("{TF} Bob {hi}", 50)).toBe("(TF) Bob (hi)");
	});
});

describe("Discord to global chat", () => {
	/** One line of a member, with the author chat shows for it. */
	const lineOf = async (discordId: string, name?: string) => {
		const id = messageId();
		expect(await say(discordId, "hi", { id, name, username: "kiwi_tf" })).toBe(
			"posted"
		);
		const row = await ChatMessageModel.findById(discordLineId(id))
			.orFail()
			.lean();
		const author = authorOfRow(await loadAuthors([row.steamId]), row);
		return { author, row };
	};
	const asPlayer = async (
		discordId: string,
		player: keyof typeof steamIds & keyof typeof userIds
	) => {
		const { author, row } = await lineOf(discordId);
		expect(row.steamId).toBe(steamIds[player]);
		expect(String(row.userId)).toBe(userIds[player] as string);
		// Their Discord username is not kept.
		expect(row.discordUsername).toBeUndefined();
		expect(author.name).toBe(player);
		expect(author.discordUsername).toBeUndefined();
	};
	const asDiscordMember = async (discordId: string) => {
		const { author, row } = await lineOf(discordId);
		expect(row.steamId).toBe(`discord:${sha256(discordId).slice(0, 16)}`);
		expect(row.userId ?? null).toBeNull();
		expect(row).toMatchObject({
			channel: GLOBAL_CHAT_CHANNEL,
			discordName: "Kiwi [SG]",
			discordUsername: "kiwi_tf",
			global: true,
			mentions: [],
			serverName: "Discord",
		});
		expect(author).toMatchObject({
			discordUsername: "kiwi_tf",
			name: "Kiwi [SG]",
		});
	};
	const unsetOf = (choice: object) =>
		Object.fromEntries(
			["shareRank", "showInChat"]
				.filter((key) => !(key in choice))
				.map((key) => [key, 1])
		);
	/** Alpha's own choices; none = linked and never chose. */
	const choose = (choice: { shareRank?: boolean; showInChat?: boolean }) =>
		AccountModel.updateOne(
			{ accountId: ID.alpha, providerId: "discord" },
			{ $set: choice, $unset: unsetOf(choice) }
		);

	test("a linked member who never chose shows as their titan player", () =>
		asPlayer(ID.alpha, "Alpha"));

	test("a member who turned sharing on shows as their titan player", () =>
		asPlayer(ID.bravo, "Bravo"));

	test("a member who turned it off shows with Discord name and username", async () => {
		await choose({ shareRank: false });
		await asDiscordMember(ID.alpha);
		// The switch for chat alone goes before sharing, both ways.
		await choose({ shareRank: false, showInChat: true });
		await asPlayer(ID.alpha, "Alpha");
		await choose({ shareRank: true, showInChat: false });
		await asDiscordMember(ID.alpha);
		await choose({ showInChat: false });
		await asDiscordMember(ID.alpha);
		await choose({});
		await asPlayer(ID.alpha, "Alpha");
	});

	test("a private profile shows with Discord name and username", () =>
		asDiscordMember(ID.hidden));

	test("a member without a link shows with Discord name and username", () =>
		asDiscordMember(ID.nobody));

	test("a username that is the name shows once; an older bot sends none", async () => {
		const same = await lineOf(ID.nobody, "Kiwi_TF");
		expect(same.row.discordName).toBe("Kiwi_TF");
		expect(same.row.discordUsername).toBeUndefined();
		expect(same.author.discordUsername).toBeUndefined();
		expect(await say(ID.nobody, "older")).toBe("posted");
		const row = await ChatMessageModel.findOne({ message: "older" }).lean();
		expect(row?.discordName).toBe("Kiwi [SG]");
		expect(row?.discordUsername).toBeUndefined();
	});

	test("the same message twice is one line; codes, commands and old messages", async () => {
		const id = messageId();
		expect(await say(ID.nobody, "\u0007FF0000hi\u0001 all", { id })).toBe(
			"posted"
		);
		expect(await say(ID.nobody, "hi all", { id })).toBe("duplicate");
		expect(await say(ID.nobody, "!rtv")).toBe("empty");
		expect(await say(ID.nobody, "\u0003 ")).toBe("empty");
		expect(await say(ID.nobody, "a gap", { id: messageId(90_000) })).toBe(
			"posted"
		);
		expect(await say(ID.nobody, "old", { id: messageId(130_000) })).toBe(
			"late"
		);
		const rows = await stored();
		// By id, and so by when they were written.
		expect(rows.map((row) => row.message)).toEqual(["a gap", "hi all"]);
		expect(String(rows[1]?._id)).toBe(String(discordLineId(id)));
	});

	test("a ban or a gag of the linked player holds, shown or not", async () => {
		await markNetworkGag(steamIds.Bravo, { marks: ["gag"], on: true });
		expect(await say(ID.bravo, "gagged")).toBe("refused");
		await BanModel.create({
			permanent: true,
			reason: "test",
			steamId: steamIds.Alpha,
		});
		expect(await say(ID.alpha, "banned")).toBe("refused");
		expect(await stored()).toEqual([]);
	});

	test("too many lines of one member are left out", async () => {
		const results: (string | undefined)[] = [];
		// All written in the same ten seconds, whenever the test runs.
		const ago = Date.now() % 10_000;
		const ids = Array.from({ length: 6 }, () => messageId(ago));
		const id = ids[0] as string;
		for (const [i, own] of ids.entries()) {
			// biome-ignore lint/performance/noAwaitInLoops: one after the other
			results.push(await say(ID.nobody, `line ${i}`, { id: own }));
		}
		expect(results.filter((r) => r === "posted")).toHaveLength(5);
		expect(results.at(-1)).toBe("limited");
		// A bot that restarted hands in again what it already had.
		expect(await say(ID.nobody, "line 0", { id })).toBe("duplicate");
		expect(await say(ID.bravo, "someone else")).toBe("posted");
	});

	test("lines written over two minutes and handed in at once all come", async () => {
		const texts = Array.from({ length: 8 }, (_, i) => `line ${i}`);
		for (const [i, text] of texts.entries()) {
			const id = messageId((texts.length - i) * 12_000);
			// biome-ignore lint/performance/noAwaitInLoops: one after the other
			expect(await say(ID.nobody, text, { id })).toBe("posted");
		}
		expect((await stored()).map((row) => row.message)).toEqual(texts);
	});

	test("a message deleted in Discord leaves global chat", async () => {
		const id = messageId();
		await say(ID.nobody, "oops", { id });
		await globalLine({ message: "stays" });
		const { body } = await call("/chat/delete", {
			body: { messageIds: [id, messageId()] },
			method: "POST",
		});
		expect(body.removed).toBe(1);
		expect((await stored()).map((row) => row.message)).toEqual(["stays"]);
	});

	test("needs the bot's token, and the request log names nobody", async () => {
		const { status } = await call("/chat/post", {
			body: {
				discordId: ID.nobody,
				messageId: messageId(),
				name: "x",
				text: "x",
			},
			method: "POST",
			token: "x".repeat(40),
		});
		expect(status).toBe(401);
		await say(ID.nobody, "a private word", { requestId: "chat-post-log" });
		const entry = JSON.stringify(await eventFor("chat-post-log"));
		expect(entry).toContain("posted");
		for (const secret of [ID.nobody, "a private word", "Kiwi"]) {
			expect(entry).not.toContain(secret);
		}
	});
});

describe("global chat to Discord", () => {
	/** The cursor of now. */
	const start = async () => {
		const { body, status } = await call("/chat/listen", {
			body: {},
			method: "POST",
		});
		expect(status).toBe(200);
		expect(body.lines).toEqual([]);
		return body.cursor as string;
	};

	test("global lines come out as safe text, lines from Discord do not", async () => {
		const cursor = await start();
		await say(ID.bravo, "from Discord");
		await globalLine({ global: false, message: "one server only" });
		await globalLine({ message: "\u0007FF0000@everyone **hi**" });
		const { cursor: next, lines } = await listenForDiscord({
			cursor,
			wait: 5000,
		});
		expect(lines).toHaveLength(1);
		const [first] = lines;
		expect(first?.line).toStartWith("**Web** Bravo: ");
		expect(first?.line).toContain("everyone");
		expect(first?.line).not.toContain("**hi**");
		expect(first?.line).not.toContain("FF0000");
		const after = await listenForDiscord({ cursor: next, wait: 50 });
		expect(after.lines).toEqual([]);
	});

	test("after a restart the bot goes on after the last line it posted", async () => {
		const texts = (answer: { lines: { line: string }[] }) =>
			answer.lines.map(({ line }) => line.split(": ").at(-1));
		const cursor = await start();
		await globalLine({ message: "one" });
		const first = await listenForDiscord({ cursor, wait: 5000 });
		expect(texts(first)).toEqual(["one"]);
		// It stopped before it said that "one" is posted.
		expect(texts(await listenForDiscord({}))).toEqual(["one"]);
		expect(
			await listenForDiscord({ cursor: first.cursor, done: true })
		).toEqual({ cursor: first.cursor, lines: [] });
		expect(texts(await listenForDiscord({}))).toEqual([]);
		await globalLine({ message: "two" });
		expect(texts(await listenForDiscord({}))).toEqual(["two"]);
		// A late call of the bot before it does not turn the place back.
		await listenForDiscord({ cursor, done: true });
		expect(texts(await listenForDiscord({}))).toEqual(["two"]);
	});

	test("more missed lines than one answer holds come with the next call", async () => {
		await listenForDiscord({ cursor: await start(), done: true });
		await Promise.all(
			Array.from({ length: 31 }, (_, i) => globalLine({ message: `n${i}` }))
		);
		const first = await listenForDiscord({});
		expect(first.lines).toHaveLength(30);
		const rest = await listenForDiscord({ cursor: first.cursor, wait: 5000 });
		expect(rest.lines.map(({ line }) => line)).toEqual(["**Web** Bravo: n30"]);
	});

	test("a gagged player's website lines stay out", async () => {
		await markNetworkGag(steamIds.Bravo, { marks: ["gag"], on: true });
		const cursor = await start();
		await globalLine({ message: "quiet" });
		const { lines } = await listenForDiscord({ cursor, wait: 500 });
		expect(lines).toEqual([]);
	});
});
