// GET /votes/open (#401): the votes players can vote on now, featured first.
//
// Run: bun test src/services/game/players-chat/open-votes.test.ts
import { beforeAll, beforeEach, expect, test } from "bun:test";
import { mongoose, VoteModel } from "@hype/db";
import { OpenVotesResponse } from "@hype/game-contract";

import type { App } from "../../../app";
import { createSimServer } from "../testing/sim";
import { getJson, resetPlayersChat, setupPlayersChat } from "./testing";
import { DAY_MS } from "./util";

let app: App;

beforeAll(async () => {
	app = await setupPlayersChat();
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
});

const days = (count: number) => new Date(Date.now() + count * DAY_MS);
const vote = (title: string, more: Record<string, unknown> = {}) => ({
	createdAt: days(-1),
	title,
	userId: new mongoose.Types.ObjectId(),
	...more,
});

async function openTitles(): Promise<string[]> {
	const sim = await createSimServer(app);
	const { body, status } = await getJson(sim, "/votes/open");
	expect(status).toBe(200);
	return OpenVotesResponse.parse(body).items.map(
		({ featured, title }) => `${featured ? "featured " : ""}${title}`
	);
}

test("featured first, then the newest; closed, ended and deleted ones are left out", async () => {
	await VoteModel.create([
		vote("older", { createdAt: days(-3), endsAt: days(2) }),
		vote("newer {titanred}map"),
		vote("old featured", { createdAt: days(-400), official: true }),
		vote("old without an end", { createdAt: days(-400) }),
		vote("old with an end", { createdAt: days(-400), endsAt: days(1) }),
		vote("ended", { endsAt: days(-0.5), official: true }),
		vote("accepted", { official: true, result: "accepted" }),
		vote("closed", { result: "closed" }),
		vote("closed by staff", { result: "closed_mod" }),
		vote("deleted", { deleted: true }),
	]);
	expect(await openTitles()).toEqual([
		"featured old featured",
		"newer map",
		"older",
		"old with an end",
	]);
});

test("no open vote is an empty list, and many are cut to five", async () => {
	expect(await openTitles()).toEqual([]);
	await resetPlayersChat();
	await VoteModel.create(
		Array.from({ length: 7 }, (_, i) =>
			vote(`vote ${i}`, { createdAt: days(-i - 1) })
		)
	);
	expect(await openTitles()).toEqual([
		"vote 0",
		"vote 1",
		"vote 2",
		"vote 3",
		"vote 4",
	]);
});

test("a vote of the old site has no backslashes in its title", async () => {
	await VoteModel.create([
		vote(String.raw`Bring back the Beggar\'s Bazooka`, { legacyId: 7 }),
	]);
	expect(await openTitles()).toEqual(["Bring back the Beggar's Bazooka"]);
});
