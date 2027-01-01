// What a party leaves behind when somebody goes: places in the server queue,
// invites and questions to join. The rest: party.test.ts.
import { beforeEach, describe, expect, test } from "bun:test";
import {
	type OpenParties,
	PARTY_ASK_MS,
	PARTY_AWAY_MS,
	PARTY_GONE_MS,
	type PartyState,
} from "@hype/contracts/party";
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

/** The member's page was last open `ms` ago. */
const silent = async ({ steamId }: TestUser, ms: number) =>
	await PartyModel.updateOne(
		{ "members.steamId": steamId },
		{ $set: { "members.$.seenAt": new Date(Date.now() - ms) } }
	);

let port = 29_515;
async function serverWith(...on: TestUser[]) {
	port += 1;
	const { _id } = await GameServerModel.create({
		address: `203.0.113.13:${port}`,
		tags: [],
	});
	await seedLive(_id, {
		hostname: "[SG] Dustbowl #1",
		map: "cp_dustbowl",
		mission: "",
		playerList: on.map(({ steamId }, n) => ({
			class: 3,
			name: `P${n}`,
			score: 0,
			sessionTime: 60,
			steamId,
			team: 2,
		})),
		players: on.length,
		slots: 10,
	});
	clearCache();
	return String(_id);
}
const emptyServer = () => serverWith();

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

test("a member who still waits after the leader left the queue can leave it", async () => {
	const id = await emptyServer();
	const { code } = await start();
	await ok("/join", friend, { code });
	await ok("/ready", friend, { ready: true });
	const queued = await call("POST", "/servers/queue", {
		body: { serverIds: [id], title: "Dustbowl" },
		user: leader,
	});
	expect(queued.status).toBe(200);
	const mine = async () =>
		(await (
			await call("GET", "/servers/queue", { user: friend })
		).json()) as ServerQueueState;
	const leave = () => call("POST", "/servers/queue/leave", { user: friend });

	expect(await mine()).toMatchObject({ mayLeave: false, state: "waiting" });
	expect(await codeOf(await leave())).toBe("PARTY_LEADER_PICKS");
	// The leader got onto their server: that ends their own place alone.
	await ServerQueueModel.deleteOne({ steamId: leader.steamId });
	expect(await mine()).toMatchObject({ mayLeave: true, state: "waiting" });
	expect((await leave()).status).toBe(200);
	expect((await mine()).state).toBe("idle");
	expect((await read(friend)).party?.members).toHaveLength(2);
});

test("the leader leaves: the lead goes to somebody who is there", async () => {
	const { code } = await start();
	await ok("/join", friend, { code });
	await ok("/join", other, { code });
	await silent(friend, PARTY_AWAY_MS + 1000);
	await ok("/leave", leader);
	expect((await read(other)).party?.leading).toBe(true);
});

test("back after a break: starting a party makes a new one", async () => {
	const old = await start();
	await silent(leader, PARTY_GONE_MS + 1000);
	expect((await read(leader)).party).toBeNull();
	const { id } = await start();
	expect(id).not.toBe(old.id);
	expect((await read(leader)).party?.id).toBe(id);
	expect(await PartyModel.countDocuments()).toBe(1);
});

test("back after a break: a party that went on without them stays", async () => {
	const old = await start();
	await ok("/join", friend, { code: old.code });
	await silent(leader, PARTY_GONE_MS + 1000);
	const { id, members } = await start();
	expect(id).not.toBe(old.id);
	expect(members).toHaveLength(1);
	const { party } = await read(friend);
	expect(party).toMatchObject({ id: old.id, leading: true });
	expect(party?.members).toHaveLength(1);
});

test("a server that stops puts nobody out who just played on it", async () => {
	await serverWith(friend);
	const { code } = await start();
	await ok("/join", friend, { code });
	// They play since long ago, without a page.
	await silent(friend, PARTY_GONE_MS + 1000);
	expect((await ok("/check", leader)).party?.members).toHaveLength(2);
	await ServerLiveModel.deleteMany({});
	clearCache();
	expect((await ok("/check", leader)).party?.members).toHaveLength(2);
});

test("a party that outgrew what it plays can still change who may join", async () => {
	const { code } = await start();
	await ok("/join", friend, { code });
	// Started for one while the other was away.
	await PartyModel.updateOne(
		{ "members.steamId": leader.steamId },
		{ $set: { size: 1 } }
	);
	const { party } = await ok("/settings", leader, { joinMode: "invite" });
	expect(party?.joinMode).toBe("invite");
});

test("eight in a party for six: who may join can change, a mission cannot be picked (#4945)", async () => {
	const { code } = await start();
	const more = await Promise.all(Array.from({ length: 5 }, () => makeUser()));
	for (const user of [friend, other, ...more]) {
		// biome-ignore lint/performance/noAwaitInLoops: one after the other
		await ok("/join", user, { code });
	}
	await PartyModel.updateOne(
		{ "members.steamId": leader.steamId },
		{ $set: { size: 6 } }
	);
	const { party } = await ok("/settings", leader, { joinMode: "ask" });
	expect(party?.joinMode).toBe("ask");
	expect(party?.members).toHaveLength(8);
	const { _id } = await GameServerModel.create({
		address: "203.0.113.13:29500",
		tags: ["mvm"],
	});
	await seedLive(_id, {
		hostname: "[SG] Mann vs. Machine #1",
		map: "mvm_decoy",
		mission: "advanced2",
		slots: 10,
	});
	clearCache();
	const refused = await post("/settings", leader, {
		target: "mission:mvm_decoy/mvm_decoy_advanced2",
	});
	expect(refused.status).toBe(409);
	expect(await codeOf(refused)).toBe("PARTY_TOO_BIG");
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

test("of many, the five newest are shown, the newest first", async () => {
	const sent: string[] = [];
	for (let n = 0; n < 6; n += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: one invite after the other
		const host = await makeUser();
		const { party } = await ok("/invites", host, { steamId: friend.steamId });
		const id = party?.id ?? "";
		await PartyModel.updateOne(
			{ _id: id },
			{ $set: { "invites.0.sentAt": new Date(Date.now() - (6 - n) * 1000) } }
		);
		sent.push(id);
	}
	const { invites } = await read(friend);
	expect(invites.map(({ id }) => id)).toEqual(sent.slice(1).reverse());
});

test("a question to join that lapsed can be asked again", async () => {
	const { id } = await start({ joinMode: "ask" });
	const asked = async () => {
		const res = await call("GET", "/servers/party/open", { user: friend });
		return ((await res.json()) as OpenParties).items.map((one) => one.asked);
	};
	await ok("/join", friend, { id });
	expect(await asked()).toEqual([true]);
	// Nobody opened the party since: the question is still stored.
	const longAgo = new Date(Date.now() - PARTY_ASK_MS - 1000);
	await PartyModel.updateOne(
		{ "requests.steamId": friend.steamId },
		{ $set: { "requests.$.sentAt": longAgo } }
	);
	expect(await asked()).toEqual([false]);
	await ok("/join", friend, { id });
	expect(await asked()).toEqual([true]);
	expect((await read(leader)).party?.requests).toHaveLength(1);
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
