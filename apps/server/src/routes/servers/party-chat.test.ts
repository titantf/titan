// The chat of a party over HTTP (titantf/titan#2202): real app, real MongoDB.
import { beforeEach, describe, expect, test } from "bun:test";
import type { PartyState } from "@hype/contracts/party";
import type { PartyChat } from "@hype/contracts/party-chat";

import {
	call,
	codeOf,
	makeUser,
	setupAppDatabase,
	type TestUser,
} from "../market/testing/posts-http";

const {
	GamePlayerPushModel,
	GamePresenceModel,
	PartyMessageModel,
	PartyModel,
	ServerQueueModel,
	mongoose,
} = await import("@hype/db");
const { markNetworkGag } = await import("../../services/chat/network-gags");

setupAppDatabase();

let leader: TestUser;
let friend: TestUser;
let other: TestUser;

beforeEach(async () => {
	await Promise.all([
		GamePlayerPushModel.deleteMany({}),
		GamePresenceModel.deleteMany({}),
		PartyMessageModel.deleteMany({}),
		PartyModel.deleteMany({}),
		ServerQueueModel.deleteMany({}),
	]);
	[leader, friend, other] = (await Promise.all([
		makeUser(),
		makeUser(),
		makeUser(),
	])) as [TestUser, TestUser, TestUser];
});

const post = (path: string, user: TestUser, body?: unknown) =>
	call("POST", `/servers/party${path}`, { body, user });

async function press(path: string, user: TestUser, body?: unknown) {
	const res = await post(path, user, body);
	expect(res.status).toBe(200);
	return ((await res.json()) as PartyState).party;
}

/** The leader's party with `friend` in it; its code. */
async function together() {
	const code = (await press("", leader, {}))?.code;
	await press("/join", friend, { code });
	return code;
}

async function chat(res: Response) {
	expect(res.status).toBe(200);
	return ((await res.json()) as PartyChat).items;
}
const say = async (user: TestUser, text: string) =>
	await chat(await post("/chat", user, { text }));
const read = async (user: TestUser) =>
	await chat(await call("GET", "/servers/party/chat", { user }));
const news = async (user: TestUser) => {
	const res = await call("GET", "/servers/party", { user });
	return ((await res.json()) as PartyState).party?.chat;
};
const told = (items: PartyChat["items"]) =>
	items.map(({ author, kind, text }) => [kind, author.steamId, text]);

describe("the chat of a party", () => {
	test("members alone read and write it", async () => {
		await together();
		expect((await call("GET", "/servers/party/chat")).status).toBe(401);
		const outside = await call("GET", "/servers/party/chat", { user: other });
		expect(outside.status).toBe(409);
		expect(await codeOf(outside)).toBe("PARTY_NONE");
		expect((await post("/chat", other, { text: "hi" })).status).toBe(409);
		expect((await post("/chat", friend, { text: "   " })).status).toBe(400);
		expect(
			(await post("/chat", friend, { text: "a".repeat(301) })).status
		).toBe(400);
		await say(friend, "  hello  ");
		expect((await read(leader)).at(-1)).toMatchObject({
			author: { steamId: friend.steamId },
			kind: "text",
			mine: false,
			text: "hello",
		});
	});

	test("who comes, goes and leads is told; you see it since you joined", async () => {
		const code = await together();
		await say(leader, "before");
		await press("/join", other, { code });
		await press("/remove", leader, { steamId: friend.steamId });
		await press("/leave", leader);
		expect(told(await read(other))).toEqual([
			["join", other.steamId, ""],
			["remove", friend.steamId, ""],
			["leave", leader.steamId, ""],
			["lead", other.steamId, ""],
		]);
		await press("/leave", other);
		expect(await PartyMessageModel.countDocuments()).toBe(0);
	});

	test("unread is the player's own and the same on every device", async () => {
		await together();
		expect((await news(leader))?.unread).toBe(0);
		await say(friend, "one");
		const items = await say(friend, "two");
		expect(await news(leader)).toEqual({
			last: items.at(-1)?.id ?? null,
			unread: 2,
		});
		expect((await news(friend))?.unread).toBe(0);
		const seen = (n: number) =>
			post("/chat/read", leader, { last: items.at(n)?.id });
		await seen(-2);
		expect((await news(leader))?.unread).toBe(1);
		await seen(-1);
		// An answer that comes late does not make them new again.
		await seen(-2);
		expect((await news(leader))?.unread).toBe(0);
	});

	test("a member on one of our servers gets it there, on one line", async () => {
		await together();
		await GamePresenceModel.collection.insertOne({
			endedAt: null,
			serverId: new mongoose.Types.ObjectId(),
			startedAt: new Date(),
			steamId: leader.steamId,
			userId: new mongoose.Types.ObjectId(),
		});
		await say(friend, "go\n{red}now");
		const pushes = await GamePlayerPushModel.find().lean();
		expect(pushes).toMatchObject([
			{
				notice: { data: { text: "go (red)now" }, kind: "party.chat" },
				steamId: leader.steamId,
			},
		]);
	});

	test("a mute on our servers holds here too", async () => {
		await together();
		await markNetworkGag(friend.steamId, { marks: ["gag"], on: true });
		const res = await post("/chat", friend, { text: "hi" });
		expect(res.status).toBe(403);
		expect(await codeOf(res)).toBe("MUTED");
	});
});
