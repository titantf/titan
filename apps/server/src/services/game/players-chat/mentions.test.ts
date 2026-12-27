// @mentions across the game servers and the website (titantf/titan#1568): who
// a line means, whose server says "X has mentioned you.", who hears of it on
// the website, and what the website shows.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import { byteLength } from "@hype/contracts/name-tags";
import {
	ChatMessageModel,
	FeatureFlagModel,
	InventoryItemModel,
	NotificationModel,
	ProfileModel,
	RateLimitModel,
	StoreItemModel,
} from "@hype/db";

import type { App } from "../../../app";
import { MENTION_PEOPLE_CACHE } from "../../chat/mention-people";
import { listMessages, postMessage } from "../../chat/messages";
import { lastMessages } from "../../chat/previews";
import { makeUser, profileOf } from "../../commerce/test-helpers";
import { clearFlagsCache } from "../../core/flags";
import { setBlock } from "../../social/blocks";
import { clearCache } from "../../stats/cache";
import { createSimServer, type SimServer } from "../testing/sim";
import {
	A,
	B,
	C,
	getJson,
	resetPlayersChat,
	setupPlayersChat,
} from "./testing";

let app: App;

beforeAll(async () => {
	app = await setupPlayersChat();
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
	await Promise.all([
		FeatureFlagModel.deleteMany({}),
		RateLimitModel.deleteMany({}),
	]);
	clearFlagsCache();
	clearCache(MENTION_PEOPLE_CACHE);
});

/**
 * A player on the server, in its own player list too. `drain`, as the plugin
 * does: on a slow machine the server answers "retry" after 5 s
 * (BATCH_TIME_BUDGET_MS), and one flush would leave the join unsent.
 */
async function join(sim: SimServer, steamId: string, name: string) {
	sim.connect(steamId, name);
	sim.emit("server.player", null, { action: "join", name, steamId });
	await sim.drain();
	clearCache(MENTION_PEOPLE_CACHE);
}

async function say(
	sim: SimServer,
	steamId: string,
	message: string,
	extra: Record<string, unknown> = {}
) {
	sim.emit("chat.message", steamId, { crossChat: true, message, ...extra });
	await sim.drain();
}

/** The stored mentions of a line. */
async function stored(message: string) {
	const row = await ChatMessageModel.findOne({ message }).lean();
	return row?.mentions?.map(({ length, notify, start, steamId }) => ({
		length,
		notify,
		start,
		steamId,
	}));
}

interface Page {
	items: {
		mentions: string[];
		message: string;
		name: string;
		styled: string;
	}[];
	nextCursor: string;
}

const listen = async (sim: SimServer, after?: string, wait = 0) =>
	(
		await getJson<Page>(
			sim,
			`/chat/messages${after ? `?after=${after}&wait=${wait}` : ""}`
		)
	).body;

/** One player on each of two servers: A "Alpha", B "Kiwi" (or `name`). */
async function twoServers(name = "Kiwi") {
	const one = await createSimServer(app, { name: "Titan.TF | One" });
	const two = await createSimServer(app, { name: "Titan.TF | Two" });
	await join(one, A, "Alpha");
	await join(two, B, name);
	return { one, two };
}

/** A line as titan-chat draws it: name, divider, the message in green. */
const drawn = (message: string) =>
	`\u0001\u0007FF0000Alpha\u0007FFFFFF : \u000700FF00${message}`;

/** The line a game server gets back for its own chat. */
async function ownLine(
	sim: SimServer,
	message: string,
	extra: Record<string, unknown> = {}
) {
	const res = await sim.request("POST", "/chat/mentions", {
		message,
		styled: drawn(message),
		...extra,
	});
	expect(res.status).toBe(200);
	return (await res.json()) as {
		hear: string[];
		mentions: string[];
		styled: string;
	};
}

/** B wears a Titan+ title and the name tag "Sir". */
async function dress(sim: SimServer) {
	await ProfileModel.updateOne(
		{ steamId: B },
		{ $set: { customTitle: "Boss", customTitleColor: "ABCDEF" } }
	);
	const item = await StoreItemModel.create({
		function: "e7b53b",
		legacyId: 7999,
		name: "Name Tag: Sir",
		price: 0,
		quality: "Rare",
		type: "Name Tag",
	});
	const profile = await ProfileModel.findOne({ steamId: B }).lean();
	const row = await InventoryItemModel.create({
		itemId: item._id,
		steamId: B,
		userId: profile?.userId,
	});
	sim.emit("items.equip", B, { inventoryId: String(row._id), slot: "nametag" });
	await sim.flush();
}

/** "Kiwi" with everything `dress` gave, then the message's own colour. */
const DRESSED =
	"\u0007ABCDEFBoss\u00A0\u0007E7B53BSir\u00A0\u0007FFFFFFKiwi\u000700FF00";

describe("a mention shows the player's name and look in game (#1568)", () => {
	test("on the sender's own server, for a player there and elsewhere", async () => {
		const { one, two } = await twoServers();
		await dress(two);
		expect(await ownLine(one, "hi @kiwi!")).toEqual({
			hear: [],
			mentions: [B],
			styled: drawn(`hi ${DRESSED}!`),
		});
		// The server knows its own players to the second: its answer counts.
		await join(one, C, "Kiwi Bird");
		const local = await ownLine(one, "hi @kiwi!", {
			players: [{ steamId: C, typed: "kiwi" }],
		});
		expect(local.mentions).toEqual([C]);
		expect(local.styled).toContain("Kiwi\u00A0Bird\u000700FF00!");
	});

	test("on the other server, in the relayed line", async () => {
		const { one, two } = await twoServers();
		await dress(two);
		const { nextCursor } = await listen(two);
		await say(one, A, "hi @kiwi!", { styled: drawn("hi @kiwi!") });
		const page = await listen(two, nextCursor, 5);
		expect(page.items).toMatchObject([
			{ mentions: [B], name: "Alpha", styled: drawn(`hi ${DRESSED}!`) },
		]);
	});

	test("the full name, spaces and symbols included, never AFK", async () => {
		const { one } = await twoServers("AFK | big Kiwi ™");
		const { mentions, styled } = await ownLine(one, "hi @kiwi and @kiwi");
		expect(mentions).toEqual([B]);
		expect(styled.split("big\u00A0Kiwi\u00A0™")).toHaveLength(3);
		expect(styled).not.toContain("AFK");
		expect(styled).not.toContain("@");
	});

	test("a team line names nobody on another server", async () => {
		const { one } = await twoServers();
		expect(await ownLine(one, "hi @kiwi!", { teamOnly: true })).toEqual({
			hear: [],
			mentions: [],
			styled: drawn("hi @kiwi!"),
		});
	});

	test("a long line drops the tags before it is split, never the name", async () => {
		const { one, two } = await twoServers();
		await dress(two);
		const message = `@kiwi ${"x".repeat(190)}`;
		const { styled } = await ownLine(one, message);
		expect(byteLength(styled)).toBeLessThanOrEqual(252);
		expect(styled).toContain("Kiwi");
		expect(styled).not.toContain("Sir");
		// The server tag of a !gc line counts too: here only the bare name fits.
		const short = `@kiwi ${"x".repeat(185)}`;
		const tagged = await ownLine(one, short, { before: 30 });
		expect(byteLength(tagged.styled)).toBeLessThanOrEqual(222);
		expect(tagged.styled).toContain("Kiwi");
	});
});

describe("who hears a mention sound (#2013)", () => {
	test("the players the server matched, never one who blocked the author", async () => {
		const one = await createSimServer(app, { name: "Titan.TF | One" });
		await join(one, A, "Alpha");
		await join(one, B, "Kiwi");
		await join(one, C, "Mango");
		const players = [
			{ steamId: B, typed: "kiwi" },
			{ steamId: C, typed: "mango" },
			{ steamId: B, typed: "kiwi" },
		];
		const hear = async (extra: Record<string, unknown>) =>
			(await ownLine(one, "@kiwi @mango @kiwi", { players, ...extra })).hear;
		expect(await hear({ author: A })).toEqual([B, C]);
		// Their own name in their own line is not a mention.
		expect(await hear({ author: B })).toEqual([C]);
		// A server that does not say who wrote it plays nothing.
		expect(await hear({})).toEqual([]);
		const kiwi = await ProfileModel.findOne({ steamId: B }).lean();
		if (!kiwi?.userId) {
			throw new Error("no profile");
		}
		await setBlock(kiwi.userId, A, true);
		expect(await hear({ author: A })).toEqual([C]);
	});
});

describe("@mentions across servers (#1568)", () => {
	test("a player on another server is found and told once per window", async () => {
		const { one, two } = await twoServers();
		const { nextCursor } = await listen(two);
		await say(one, A, "hi @kiwi! @kiwi");
		expect(await stored("hi @kiwi! @kiwi")).toEqual([
			{ length: 5, notify: true, start: 3, steamId: B },
			{ length: 5, notify: false, start: 10, steamId: B },
		]);
		const first = await listen(two, nextCursor, 5);
		expect(first.items).toMatchObject([
			{ mentions: [B], message: "hi @kiwi! @kiwi" },
		]);
		// Again within half a minute: still a link, no second notice.
		await say(one, A, "@kiwi again");
		const second = await listen(two, first.nextCursor, 5);
		expect(second.items).toMatchObject([
			{ mentions: [], message: "@kiwi again" },
		]);
		expect(await stored("@kiwi again")).toMatchObject([{ steamId: B }]);
	});

	test("the own server wins; its plugin tells the player itself", async () => {
		const { one } = await twoServers();
		await join(one, C, "Kiwi Bird");
		await say(one, A, "@kiwi here");
		expect(await stored("@kiwi here")).toEqual([
			{ length: 5, notify: false, start: 0, steamId: C },
		]);
	});

	test("team chat and a name several players have stay text", async () => {
		const { one, two } = await twoServers("Kiwi One");
		await say(one, A, "@kiwi team", { teamOnly: true });
		expect(await stored("@kiwi team")).toEqual([]);
		await join(two, C, "Kiwi Two");
		await say(one, A, "@kiwi which");
		expect(await stored("@kiwi which")).toEqual([]);
	});

	test("no notice for a player who blocked the author, no match for a private one", async () => {
		const { one } = await twoServers();
		const target = await ProfileModel.findOne({ steamId: B }).lean();
		if (!target?.userId) {
			throw new Error("no profile");
		}
		await setBlock(target.userId, A, true);
		await say(one, A, "@kiwi blocked");
		expect(await stored("@kiwi blocked")).toMatchObject([
			{ notify: false, steamId: B },
		]);
		await ProfileModel.updateOne(
			{ steamId: B },
			{ $set: { "settings.privateProfile": true } }
		);
		clearCache(MENTION_PEOPLE_CACHE);
		await say(one, A, "@kiwi private");
		expect(await stored("@kiwi private")).toEqual([]);
	});

	test("website to game and game to website", async () => {
		const { one } = await twoServers();
		const userId = await makeUser(
			{},
			{ lastSeenWebAt: new Date(), name: "Webby", status: "Web" }
		);
		const web = await profileOf(userId);
		if (!web) {
			throw new Error("no profile");
		}
		clearCache(MENTION_PEOPLE_CACHE);
		const actor = {
			plusUntil: null,
			role: "user",
			steamId: web.steamId,
			userId: String(userId),
		};
		const posted = await postMessage(actor, "global", "yo @kiwi");
		expect(posted.item.mentions).toEqual([
			{ length: 5, name: "Kiwi", start: 3, steamId: B },
		]);
		expect(await stored("yo @kiwi")).toMatchObject([{ notify: true }]);
		expect(await NotificationModel.countDocuments({})).toBe(0);

		await say(one, A, "hey @webby");
		const notices = await NotificationModel.find({}).lean();
		expect(notices).toMatchObject([
			{
				message: "Alpha has mentioned you in the chat.",
				type: "social.mention",
			},
		]);
		expect(String(notices[0]?.recipientId)).toBe(String(userId));
	});

	test("the website shows the name of now, old lines only what is certain", async () => {
		const { one } = await twoServers();
		await ProfileModel.updateOne({ steamId: B }, { username: "kiwibird" });
		await ChatMessageModel.create([
			{ channel: "global", message: "old @kiwi", steamId: A },
			{ channel: "global", message: "old @kiwibird", steamId: A },
		]);
		await say(one, A, "new @kiwi!");
		await ProfileModel.updateOne({ steamId: B }, { name: "Renamed" });
		const { items } = await listMessages("global", {}, null);
		const named = Object.fromEntries(
			items.map((x) => [x.message, x.mentions?.map((m) => m.name)])
		);
		expect(named).toEqual({
			"new @kiwi!": ["Renamed"],
			"old @kiwi": undefined,
			"old @kiwibird": ["Renamed"],
		});
		const { last } = await lastMessages(["global"], null);
		expect(last.get("global")?.message).toBe("new @Renamed!");
	});
});
