// GET /players/:id/sponsor-line (#99): the approved line without its scheme,
// null for Titan+ members and for players known to be under 18.
import { beforeAll, beforeEach, expect, test } from "bun:test";

import { mongoose, ProfileModel, SponsorLineModel, UserModel } from "@hype/db";
import type { PlayerSponsorLineResponse } from "@hype/game-contract";

import type { App } from "../../../app";
import { createSimServer } from "../testing/sim";
import { A, B, getJson, resetPlayersChat, setupPlayersChat } from "./testing";

const DAY_MS = 86_400_000;

let app: App;

beforeAll(async () => {
	app = await setupPlayersChat();
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
});

test("a player gets the approved line, a Titan+ member or minor does not", async () => {
	const sim = await createSimServer(app);
	sim.connect(A, "Alpha");
	await sim.heartbeat();
	await sim.flush();
	const read = async () => {
		const res = await getJson<PlayerSponsorLineResponse>(
			sim,
			`/players/${A}/sponsor-line`
		);
		expect(res.status).toBe(200);
		return res.body.line;
	};
	expect(await read()).toBeNull();

	const line = await SponsorLineModel.create({
		createdById: new mongoose.Types.ObjectId(),
		endsAt: new Date(Date.now() + DAY_MS),
		href: "https://example.com/titan",
		price: "Example price",
		sponsor: "Example",
		startsAt: new Date(Date.now() - DAY_MS),
		status: "approved",
		surfaces: ["game"],
		text: "Example text.",
	});
	expect(await read()).toEqual({
		id: String(line._id),
		link: "example.com/titan",
		sponsor: "Example",
		text: "Example text.",
	});

	await UserModel.updateOne(
		{ steamId: A },
		{
			$set: { ageBracket: "under18" },
			$setOnInsert: { email: `${A}@example.test`, name: "Alpha" },
		},
		{ upsert: true }
	);
	expect(await read()).toBeNull();
	await UserModel.updateOne({ steamId: A }, { $set: { ageBracket: "18plus" } });
	expect(await read()).not.toBeNull();

	await ProfileModel.updateOne(
		{ steamId: A },
		{ $set: { plusUntil: new Date(Date.now() + DAY_MS) } }
	);
	expect(await read()).toBeNull();
});

test("only the player's own server may ask", async () => {
	const sim = await createSimServer(app);
	sim.connect(A, "Alpha");
	await sim.heartbeat();
	await sim.flush();
	const res = await getJson(sim, `/players/${B}/sponsor-line`);
	expect(res.status).toBe(403);
});
