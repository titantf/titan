// A party that changes reaches the game at once, so its contracts count from
// then on (titantf/titan#4037). Parties themselves: party.test.ts.
import { beforeEach, expect, test } from "bun:test";
import type { PartyState } from "@hype/contracts/party";

import {
	call,
	makeUser,
	setupAppDatabase,
	type TestUser,
} from "../market/testing/posts-http";

const { GamePlayerRevModel, PartyModel } = await import("@hype/db");
const { getRevs } = await import("../../services/game/core/revs");

setupAppDatabase();

let leader: TestUser;
let friend: TestUser;
let other: TestUser;

beforeEach(async () => {
	await PartyModel.deleteMany({});
	[leader, friend, other] = (await Promise.all([
		makeUser(),
		makeUser(),
		makeUser(),
	])) as [TestUser, TestUser, TestUser];
});

async function send(path: string, user: TestUser, body: unknown = {}) {
	const res = await call("POST", `/servers/party${path}`, { body, user });
	expect(res.status).toBe(200);
	return (await res.json()) as PartyState;
}

/** Whose group contracts the game reads again since the last question. */
async function told() {
	const users = { friend, leader, other };
	const steamIds = Object.values(users).map((user) => String(user.steamId));
	const revs = await getRevs(steamIds);
	await GamePlayerRevModel.deleteMany({ steamId: { $in: steamIds } });
	return Object.entries(users)
		.filter(([, user]) => revs[String(user.steamId)]?.groupQuests)
		.map(([name]) => name);
}

test("starting, joining and leaving tell the players it concerns, Ready nobody", async () => {
	const { party } = await send("", leader);
	expect(await told()).toEqual(["leader"]);

	await send("/join", friend, { code: party?.code });
	expect(await told()).toEqual(["friend"]);
	await send("/join", other, { code: party?.code });
	expect(await told()).toEqual(["other"]);

	await send("/ready", friend, { ready: true });
	expect(await told()).toEqual([]);

	await send("/leave", friend);
	expect(await told()).toEqual(["friend"]);
	await send("/remove", leader, { steamId: other.steamId });
	expect(await told()).toEqual(["other"]);
	await send("/leave", leader);
	expect(await told()).toEqual(["leader"]);
});
