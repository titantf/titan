// Private messages in game (#1967) over HTTP: a line written on one server or
// on the website reaches only its receiver, wherever they play, under the
// website's own rules, once per typed line.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
	NEW_CONVERSATIONS_PER_HOUR,
	PRIVATE_MESSAGES_PER_MINUTE,
} from "@hype/contracts/private-messages";
import {
	BanModel,
	BlockModel,
	FollowModel,
	mongoose,
	PrivateMessageModel,
	ProfileModel,
} from "@hype/db";
import type {
	GameConversationResponse,
	GameMessageFindResponse,
	GameMessagePollResponse,
	GameMessageSendResult,
	GameMessagesResponse,
} from "@hype/game-contract";

import type { App } from "../../../../app";
import { clearCache } from "../../../stats/cache";
import { setupGameTests } from "../../testing/setup";
import { createSimServer, type SimServer } from "../../testing/sim";
import { A, B, C, getJson, resetPlayersChat } from "../testing";

const { markNetworkGag } = await import("../../../chat/network-gags");
const { readConversation } = await import("../../../social/messages/read");
const { sendPrivateMessage } = await import("../../../social/messages/send");
const { holdPrivateMessages } = await import("./deliver");

let app: App;

beforeAll(async () => {
	app = await setupGameTests([
		"Conversation",
		"Follow",
		"IdempotencyRecord",
		"Notification",
		"PrivateMessage",
		"Profile",
		"RateLimit",
	]);
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
	clearCache("chat:");
});

async function serverWith(
	players: readonly (readonly [string, string])[]
): Promise<SimServer> {
	const sim = await createSimServer(app);
	for (const [steamId, name] of players) {
		sim.connect(steamId, name);
	}
	await sim.heartbeat();
	await sim.flush();
	return sim;
}

const together = () =>
	serverWith([
		[A, "Alpha"],
		[B, "Bravo"],
	]);

async function userOf(steamId: string) {
	const profile = await ProfileModel.findOne({ steamId }).lean();
	if (!profile?.userId) {
		throw new Error(`no account for ${steamId}`);
	}
	return new mongoose.Types.ObjectId(String(profile.userId));
}

const setting = (steamId: string, fields: Record<string, unknown>) =>
	ProfileModel.collection.updateOne(
		{ steamId },
		{
			$set: Object.fromEntries(
				Object.entries(fields).map(([key, value]) => [`settings.${key}`, value])
			),
		}
	);

/** The website sends: the same service its route calls. */
const fromSite = async (from: string, to: string, text: string) =>
	await sendPrivateMessage(await userOf(from), await userOf(to), text);

/** What the website shows `viewer` of the conversation. */
const onSite = async (viewer: string, other: string) =>
	await readConversation(await userOf(viewer), other, { limit: 40 });

interface Line {
	from?: string;
	id?: string;
	seen?: number;
	text?: string;
	to?: string;
}

async function type(sim: SimServer, line: Line = {}) {
	const { from = A, id = crypto.randomUUID(), seen, text = "hello" } = line;
	const res = await sim.request(
		"POST",
		`/players/${from}/messages/${line.to ?? B}/send/${id}`,
		{ text, ...(seen === undefined ? {} : { seen }) }
	);
	return {
		body: (await res.json()) as GameMessageSendResult,
		status: res.status,
	};
}

const sent = async (sim: SimServer, line?: Line) =>
	expect(await type(sim, line)).toMatchObject({
		body: { message: "", status: "sent" },
		status: 200,
	});

/** Refused with words for the writer, and nothing stored. */
async function refused(sim: SimServer, words: string, line?: Line) {
	const before = await PrivateMessageModel.countDocuments({});
	const { body, status } = await type(sim, line);
	expect(status).toBe(200);
	expect(body.status).toBe("refused");
	expect(body.message).toContain(words);
	expect(await PrivateMessageModel.countDocuments({})).toBe(before);
}

const list = async (sim: SimServer, steamId: string) =>
	(await getJson<GameMessagesResponse>(sim, `/players/${steamId}/messages`))
		.body;

const find = async (sim: SimServer, q: string, steamId = A) =>
	(
		await getJson<GameMessageFindResponse>(
			sim,
			`/players/${steamId}/messages/find?q=${encodeURIComponent(q)}`
		)
	).body;

const poll = async (sim: SimServer, after?: string) =>
	(
		await getJson<GameMessagePollResponse>(
			sim,
			`/private-messages${after ? `?after=${after}` : ""}`
		)
	).body;

const texts = (answer: GameMessagePollResponse) =>
	answer.items.map((item) => [item.to, item.text]);

describe("a line reaches its receiver", () => {
	test("game to website", async () => {
		const sim = await together();
		await sent(sim, { text: "meet at the  {spawn}" });
		const page = await onSite(B, A);
		expect(page.items.map((row) => row.text)).toEqual(["meet at the (spawn)"]);
		expect(page.unread).toBe(1);
	});

	test("website to game, once, only to the server the receiver is on", async () => {
		const [sim, other] = await Promise.all([
			together(),
			serverWith([[C, "Charlie"]]),
		]);
		const [start, elsewhere] = await Promise.all([poll(sim), poll(other)]);
		expect(start.items).toEqual([]);
		await fromSite(C, B, "from the website");

		const answer = await poll(sim, start.cursor);
		expect(answer.items).toHaveLength(1);
		expect(answer.items[0]).toMatchObject({
			more: false,
			name: "Charlie",
			seq: 1,
			steamId: C,
			text: "from the website",
			to: B,
		});
		expect((await poll(sim, answer.cursor)).items).toEqual([]);
		expect((await poll(other, elsewhere.cursor)).items).toEqual([]);
		// Showing it in chat is not reading it.
		expect((await onSite(B, C)).unread).toBe(1);
	});

	test("server to server", async () => {
		const [one, two] = await Promise.all([
			serverWith([[A, "Alpha"]]),
			serverWith([[B, "Bravo"]]),
		]);
		const [first, second] = await Promise.all([poll(one), poll(two)]);
		await sent(one, { text: "other server" });
		expect(texts(await poll(two, second.cursor))).toEqual([
			[B, "other server"],
		]);
		expect((await poll(one, first.cursor)).items).toEqual([]);
	});

	test("an offline player finds it unread when they join", async () => {
		const sim = await together();
		sim.disconnect(B);
		await sim.flush();
		const { cursor } = await poll(sim);
		await sent(sim, { text: "for later" });
		expect((await poll(sim, cursor)).items).toEqual([]);

		const next = await serverWith([[B, "Bravo"]]);
		const inbox = await list(next, B);
		expect(inbox).toMatchObject({ inGame: true, unread: 1 });
		expect(inbox.items[0]).toMatchObject({
			mine: false,
			name: "Alpha",
			steamId: A,
			text: "for later",
			unread: 1,
		});
	});

	test("a long website message is cut, and whole in the conversation", async () => {
		const sim = await together();
		const { cursor } = await poll(sim);
		const text = "é".repeat(900);
		await fromSite(A, B, text);
		const [item] = (await poll(sim, cursor)).items;
		expect(item?.more).toBe(true);
		expect(item?.text).toBe("é".repeat(300));
		const page = await getJson<GameConversationResponse>(
			sim,
			`/players/${B}/messages/${A}`
		);
		expect(page.body.items[0]?.text).toBe(text);
	});

	test("nothing shows in game with the setting off", async () => {
		const sim = await together();
		await setting(B, { privateMessagesInGame: false });
		const { cursor } = await poll(sim);
		await sent(sim);
		expect((await poll(sim, cursor)).items).toEqual([]);
		expect(await list(sim, B)).toMatchObject({ inGame: false, unread: 1 });
	});

	test("a held call answers when somebody writes", async () => {
		const sim = await together();
		const id = new mongoose.Types.ObjectId(sim.serverId);
		const { cursor } = await poll(sim);
		const started = Date.now();
		const held = holdPrivateMessages(id, cursor, {
			live: () => false,
			recheckMs: 50,
			wait: 10,
		});
		await fromSite(A, B, "now");
		expect(texts(await held)).toEqual([[B, "now"]]);
		expect(Date.now() - started).toBeLessThan(5000);
	});
});

describe("the website's rules hold in game", () => {
	test("a block, either way", async () => {
		const sim = await together();
		const [blockerId, blockedId] = await Promise.all([userOf(B), userOf(A)]);
		await BlockModel.create({ blockedId, blockerId });
		await refused(sim, "");
		await refused(sim, "Unblock them", { from: B, to: A });
	});

	test("friends only, and nobody", async () => {
		const sim = await together();
		await setting(B, { privateMessages: "friends" });
		await refused(sim, "from friends");
		const [a, b] = await Promise.all([userOf(A), userOf(B)]);
		await FollowModel.create([
			{ followeeId: b, followerId: a },
			{ followeeId: a, followerId: b },
		]);
		await sent(sim);
		await setting(B, { privateMessages: "nobody" });
		await refused(sim, "does not take private messages");
		const page = await getJson<GameConversationResponse>(
			sim,
			`/players/${A}/messages/${B}`
		);
		expect(page.body.stop).toContain("does not take private messages");
	});

	test("muted and banned players can read but not write", async () => {
		const sim = await together();
		await fromSite(B, A, "hi");
		await markNetworkGag(A, { marks: ["gag"], on: true });
		await refused(sim, "muted");
		await markNetworkGag(A, { marks: ["gag"], on: false });
		await BanModel.create({
			expiresAt: new Date(Date.now() + 60_000),
			permanent: false,
			reason: "test",
			steamId: A,
		});
		await refused(sim, "banned");
		expect((await list(sim, A)).unread).toBe(1);
	});

	test("a gagged player's website message waits on the website (#4473)", async () => {
		const sim = await together();
		const { cursor } = await poll(sim);
		await markNetworkGag(A, { marks: ["gag"], on: true });
		await fromSite(A, B, "from the website");
		await fromSite(B, A, "from the other one");
		expect(texts(await poll(sim, cursor))).toEqual([[A, "from the other one"]]);
		expect((await onSite(B, A)).unread).toBe(1);
	});

	test("yourself and unknown players", async () => {
		const sim = await together();
		await refused(sim, "yourself", { to: A });
		await refused(sim, "", { to: "76561198999999999" });
	});

	test("the limits per minute and for new conversations", async () => {
		const sim = await together();
		for (let i = 0; i < PRIVATE_MESSAGES_PER_MINUTE; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: the limit counts one by one
			await sent(sim, { text: `line ${i}` });
		}
		await refused(sim, "too fast");

		const strangers = Array.from(
			{ length: NEW_CONVERSATIONS_PER_HOUR + 1 },
			(_, i) => [`765611980000003${10 + i}`, `Stranger ${i}`] as const
		);
		await serverWith(strangers);
		for (const [steamId] of strangers.slice(0, -1)) {
			// biome-ignore lint/performance/noAwaitInLoops: the limit counts one by one
			await sent(sim, { from: B, to: steamId });
		}
		await refused(sim, "many new players", {
			from: B,
			to: strangers.at(-1)?.[0],
		});
	});

	test("only for a player on this server", async () => {
		const sim = await together();
		await serverWith([[C, "Charlie"]]);
		const paths = ["", "/find?q=alpha", `/${A}`];
		const answers = await Promise.all(
			paths.map((path) => sim.request("GET", `/players/${C}/messages${path}`))
		);
		expect(answers.map((res) => res.status)).toEqual([403, 403, 403]);
		expect((await type(sim, { from: C })).status).toBe(403);
	});
});

describe("a typed line is stored once", () => {
	test("a retry, also at the same moment", async () => {
		const sim = await together();
		const id = crypto.randomUUID();
		await sent(sim, { id });
		await sent(sim, { id });
		const twice = crypto.randomUUID();
		const answers = await Promise.all([
			type(sim, { id: twice, text: "again" }),
			type(sim, { id: twice, text: "again" }),
		]);
		// The second one is told to ask again, or gets the first one's answer.
		expect(answers.some((answer) => answer.status === 200)).toBe(true);
		expect(answers.every((answer) => [200, 409].includes(answer.status))).toBe(
			true
		);
		await sent(sim, { id: twice, text: "again" });
		expect(await PrivateMessageModel.countDocuments({})).toBe(2);
	});

	test("the id belongs to one line", async () => {
		const sim = await together();
		const id = crypto.randomUUID();
		await sent(sim, { id });
		expect((await type(sim, { id, text: "something else" })).status).toBe(409);
		expect((await type(sim, { id: "not-a-uuid" })).status).toBe(400);
	});
});

describe("what counts as read", () => {
	test("opening it in !dm, up to the message that was open", async () => {
		const sim = await together();
		await fromSite(A, B, "one");
		await fromSite(A, B, "two");
		const res = await sim.request("POST", `/players/${B}/messages/${A}/read`, {
			seq: 1,
		});
		expect(await res.json()).toEqual({ unread: 1 });
		expect((await list(sim, B)).unread).toBe(1);
	});

	test("answering, up to the last message the game showed", async () => {
		const sim = await together();
		await fromSite(A, B, "one");
		await fromSite(A, B, "two");
		await sent(sim, { from: B, seen: 1, text: "answer", to: A });
		expect((await onSite(B, A)).unread).toBe(1);
		const mine = (await onSite(A, B)).items.filter((row) => row.mine);
		expect(mine.map((row) => [row.text, Boolean(row.readAt)])).toEqual([
			["two", false],
			["one", true],
		]);
	});
});

describe("whom a name means", () => {
	const everyone = () =>
		serverWith([
			[A, "Alpha"],
			[B, "Bravo"],
			[C, "Bravado"],
		]);

	test("two matching names are asked, never guessed", async () => {
		const answer = await find(await everyone(), "brav");
		expect(answer.match).toBeNull();
		expect(answer.items.map((item) => item.steamId).sort()).toEqual([B, C]);
	});

	test("a full name, a part only one has, and a SteamID", async () => {
		const sim = await everyone();
		const matches = await Promise.all(
			["BRAVO", "bravá", B, "nobody has this", "Alpha"].map((q) => find(sim, q))
		);
		expect(matches.map((answer) => answer.match)).toEqual([
			B,
			C,
			B,
			null,
			// Never the writer.
			null,
		]);
	});
});
