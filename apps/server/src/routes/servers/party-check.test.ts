// What an open page's check of the party costs (titantf/titan#4614): it asks
// every few seconds, so it waits for as few reads as it can. Parties
// themselves: party.test.ts.
import { beforeEach, expect, setSystemTime, spyOn, test } from "bun:test";
import { PARTY_GONE_MS, type PartyState } from "@hype/contracts/party";

import {
	call,
	makeUser,
	setupAppDatabase,
	type TestUser,
} from "../market/testing/posts-http";

const { GameServerModel, PartyModel, ServerLiveModel } = await import(
	"@hype/db"
);
const { clearCache } = await import("../../services/stats/cache");
const { seedLive } = await import("../../services/servers/live-state/testing");

setupAppDatabase();

let leader: TestUser;
let friend: TestUser;

beforeEach(async () => {
	clearCache();
	await Promise.all([
		GameServerModel.deleteMany({}),
		PartyModel.deleteMany({}),
		ServerLiveModel.deleteMany({}),
	]);
	leader = await makeUser();
	friend = await makeUser();
});

async function ok(path: string, user: TestUser, body?: unknown) {
	const res = await call("POST", `/servers/party${path}`, { body, user });
	expect(res.status).toBe(200);
	return ((await res.json()) as PartyState).party;
}

async function together(settings: Record<string, unknown> = {}) {
	const party = await ok("", leader, settings);
	await ok("/join", friend, { code: party?.code });
}

async function serverWith({ steamId }: TestUser) {
	const { _id } = await GameServerModel.create({
		address: "203.0.113.14:29715",
		tags: [],
	});
	await seedLive(_id, {
		hostname: "[SG] Dustbowl #1",
		map: "cp_dustbowl",
		playerList: [
			{ class: 3, name: "P", score: 0, sessionTime: 60, steamId, team: 2 },
		],
		players: 1,
		slots: 10,
	});
	clearCache();
	return String(_id);
}

test("reads the party and the live servers once and writes nothing", async () => {
	const id = await serverWith(friend);
	await together();
	const parties = spyOn(PartyModel, "findOne");
	const live = spyOn(ServerLiveModel, "find");
	const writes = spyOn(PartyModel, "updateOne");
	try {
		const party = await ok("/check", leader);
		const on = party?.members.map((one) => one.playingOn?.id);
		expect(on).toEqual([undefined, id]);
		const own = parties.mock.calls.filter((args) =>
			JSON.stringify(args).includes('"members.userId"')
		);
		expect(own).toHaveLength(1);
		expect(live).toHaveBeenCalledTimes(1);
		expect(writes).not.toHaveBeenCalled();
	} finally {
		parties.mockRestore();
		live.mockRestore();
		writes.mockRestore();
	}
});

test("nobody waits while what the party plays is read again", async () => {
	await serverWith(friend);
	await together({ target: "mode:dustbowl" });
	expect((await ok("/check", leader))?.map).toBe("cp_dustbowl");
	await GameServerModel.deleteMany({});
	setSystemTime(new Date(Date.now() + 10_000));
	try {
		expect((await ok("/check", leader))?.map).toBe("cp_dustbowl");
	} finally {
		setSystemTime();
	}
});

test("back after a long silence: still in, and noted as seen", async () => {
	await together();
	const gone = new Date(Date.now() - PARTY_GONE_MS - 1000);
	await PartyModel.updateOne(
		{ "members.steamId": leader.steamId },
		{ $set: { "members.$.seenAt": gone } }
	);
	const party = await ok("/check", leader);
	expect(party?.leading).toBe(true);
	expect(party?.members).toHaveLength(2);
	const { members } = await PartyModel.findOne().orFail().lean();
	const mine = members.find((one) => one.steamId === leader.steamId);
	expect(mine?.seenAt.getTime()).toBeGreaterThan(Date.now() - 10_000);
});
