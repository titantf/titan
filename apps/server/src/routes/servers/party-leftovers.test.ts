// What a party leaves behind when somebody goes: places in the server queue,
// invites and questions to join. The rest: party.test.ts.
import { beforeEach, describe, expect, test } from "bun:test";
import { PARTY_AWAY_MS, type PartyState } from "@hype/contracts/party";
import type { ServerQueueState } from "@hype/contracts/server-queue";

import {
	call,
	codeOf,
	makeUser,
	setupAppDatabase,
	type TestUser,
} from "../market/testing/posts-http";

const { GameServerModel, PartyModel, ServerLiveModel, ServerQueueModel } =
	await import("@hype/db");
const { clearCache } = await import("../../services/stats/cache");
const { seedLive } = await import("../../services/servers/live-state/testing");

setupAppDatabase();

let leader: TestUser;
let friend: TestUser;
let other: TestUser;

beforeEach(async () => {
	clearCache();
	await Promise.all([
		GameServerModel.deleteMany({}),
		PartyModel.deleteMany({}),
		ServerLiveModel.deleteMany({}),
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

async function ok(path: string, user: TestUser, body?: unknown) {
	const res = await post(path, user, body);
	expect(res.status).toBe(200);
	return (await res.json()) as PartyState;
}

async function read(user: TestUser) {
	const res = await call("GET", "/servers/party", { user });
	return (await res.json()) as PartyState;
}

async function start(settings: Record<string, unknown> = {}) {
	const { party } = await ok("", leader, settings);
	if (!party) {
		throw new Error("no party");
	}
	return party;
}

const block = async (who: TestUser, whom: TestUser) => {
	const res = await call("PUT", `/social/blocks/${whom.steamId}`, {
		body: { blocked: true },
		user: who,
	});
	expect(res.ok).toBe(true);
};

let port = 29_515;
async function emptyServer() {
	port += 1;
	const { _id } = await GameServerModel.create({
		address: `203.0.113.13:${port}`,
		tags: [],
	});
	await seedLive(_id, {
		hostname: "[SG] Dustbowl #1",
		map: "cp_dustbowl",
		mission: "",
		playerList: [],
		players: 0,
		slots: 10,
	});
	clearCache();
	return String(_id);
}

test("queueing for something else: who is away stops waiting for the old one", async () => {
	const [first, second] = [await emptyServer(), await emptyServer()];
	const { code } = await start();
	for (const user of [friend, other]) {
		// biome-ignore lint/performance/noAwaitInLoops: one after the other
		await ok("/join", user, { code });
		await ok("/ready", user, { ready: true });
	}
	const queue = (serverId: string, title: string) =>
		call("POST", "/servers/queue", {
			body: { serverIds: [serverId], title },
			user: leader,
		});
	const queueOf = async (user: TestUser) =>
		(await (
			await call("GET", "/servers/queue", { user })
		).json()) as ServerQueueState;

	expect((await queue(first, "First")).status).toBe(200);
	expect(await queueOf(other)).toMatchObject({
		state: "waiting",
		title: "First",
	});
	const longAgo = new Date(Date.now() - PARTY_AWAY_MS - 1000);
	await PartyModel.updateOne(
		{ "members.steamId": other.steamId },
		{ $set: { "members.$.seenAt": longAgo } }
	);
	expect((await queue(second, "Second")).status).toBe(200);
	expect(await queueOf(friend)).toMatchObject({
		state: "waiting",
		title: "Second",
	});
	expect((await queueOf(other)).state).toBe("idle");
	expect((await read(other)).party?.members).toHaveLength(3);
});

test("a removed member's invites open nothing any more", async () => {
	const { code, id } = await start({ joinMode: "invite" });
	await ok("/join", friend, { code });
	await ok("/invites", friend, { steamId: other.steamId });
	expect((await read(other)).invites).toMatchObject([{ id }]);
	await ok("/remove", leader, { steamId: friend.steamId });
	expect((await read(other)).invites).toHaveLength(0);
	const refused = await post("/join", other, { id });
	expect(refused.status).toBe(403);
	expect(await codeOf(refused)).toBe("PARTY_INVITE_ONLY");
	// The leader may still invite them.
	await ok("/invites", leader, { steamId: other.steamId });
	expect((await ok("/join", other, { id })).party?.members).toHaveLength(2);
});

describe("a block", () => {
	test("ends the invite between the two, whoever blocks", async () => {
		await start();
		await ok("/invites", leader, { steamId: friend.steamId });
		await ok("/invites", leader, { steamId: other.steamId });
		await block(leader, friend);
		expect((await read(friend)).invites).toHaveLength(0);
		// Somebody else's invite stays until they block too.
		expect((await read(other)).invites).toHaveLength(1);
		await block(other, leader);
		expect((await read(other)).invites).toHaveLength(0);
		expect((await read(leader)).party?.invited).toEqual([]);
	});

	test("ends the question to join", async () => {
		const { id } = await start({ joinMode: "ask" });
		await ok("/join", friend, { id });
		expect((await read(leader)).party?.requests).toHaveLength(1);
		await block(leader, friend);
		expect((await read(leader)).party?.requests).toHaveLength(0);
	});
});
