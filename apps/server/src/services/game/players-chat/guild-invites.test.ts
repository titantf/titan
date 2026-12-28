// In-game guild invites (#718): the count in `social`, the list, accept and
// decline through the website's services, what became of a closed invite, the
// presence rule, and the rev watch that carries a change to the game.
import { beforeAll, beforeEach, expect, test } from "bun:test";

import { GUILD_COLORS, GUILD_EMBLEMS } from "@hype/contracts/guilds-limits";
import {
	BanModel,
	GamePlayerRevModel,
	GuildInviteLogModel,
	GuildMemberModel,
	GuildModel,
	GuildPendingModel,
	mongoose,
	ProfileModel,
} from "@hype/db";
import type {
	GameGuildInviteResult,
	GameGuildInvitesResponse,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { applyChanges } from "../core/rev-changes";
import { setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import { A, B, C, getJson, resetPlayersChat, sectionOf } from "./testing";

const DAY_MS = 86_400_000;

let app: App;

beforeAll(async () => {
	app = await setupGameTests([
		"Guild",
		"GuildInviteLog",
		"GuildMember",
		"GuildPending",
	]);
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
});

/** Alpha (invited) and Bravo (owns the guilds) are on the server. */
async function twoPlayers(): Promise<SimServer> {
	const sim = await createSimServer(app);
	sim.connect(A, "Alpha");
	sim.connect(B, "Bravo");
	await sim.heartbeat();
	await sim.flush();
	return sim;
}

async function userOf(steamId: string) {
	const profile = await ProfileModel.findOne({ steamId }).lean();
	if (!profile?.userId) {
		throw new Error(`no account for ${steamId}`);
	}
	return profile.userId;
}

async function makeGuild(tag: string, name: string, extra = {}) {
	return await GuildModel.create({
		color: GUILD_COLORS[0],
		emblem: GUILD_EMBLEMS[0],
		joinMode: "invite",
		memberCount: 1,
		name,
		nameKey: name.toLowerCase(),
		ownerId: await userOf(B),
		tag,
		...extra,
	});
}

async function invite(guildId: mongoose.Types.ObjectId, expiresIn = DAY_MS) {
	return await GuildPendingModel.create({
		byId: await userOf(B),
		expiresAt: new Date(Date.now() + expiresIn),
		guildId,
		kind: "invite",
		steamId: A,
		userId: await userOf(A),
	});
}

const list = (sim: SimServer, steamId = A) =>
	getJson<GameGuildInvitesResponse>(sim, `/players/${steamId}/guild-invites`);

async function answer(
	sim: SimServer,
	tag: string,
	accept: boolean,
	steamId = A
) {
	const res = await sim.request(
		"POST",
		`/players/${steamId}/guild-invites/answer`,
		{ accept, tag }
	);
	return {
		body: (await res.json()) as GameGuildInviteResult,
		status: res.status,
	};
}

test("lists open invites with the guild and who sent it, and counts them", async () => {
	const sim = await twoPlayers();
	const top = await makeGuild("TOP", "Top Players");
	const old = await makeGuild("OLD", "Old Ones");
	const row = await invite(top._id);
	await invite(old._id, -1000);

	const { body, status } = await list(sim);
	expect(status).toBe(200);
	expect(body.items).toEqual([
		{
			by: "Bravo",
			expiresAt: Math.floor(row.expiresAt.getTime() / 1000),
			name: "Top Players",
			tag: "TOP",
		},
	]);
	const snap = await sim.snapshot(A, { sections: ["social"] });
	const social = sectionOf<{ guildInvites: number }>(snap, "social");
	expect(social.guildInvites).toBe(1);
	expect((await list(sim, B)).body.items).toEqual([]);
});

test("accept joins the guild and closes every other invite", async () => {
	const sim = await twoPlayers();
	const top = await makeGuild("TOP", "Top Players");
	const two = await makeGuild("TWO", "Second Guild");
	await invite(top._id);
	await invite(two._id);

	// The tag as typed, in any case.
	const { body, status } = await answer(sim, "top", true);
	expect(status).toBe(200);
	expect(body).toEqual({
		message: "You joined [TOP] Top Players.",
		status: "joined",
		tag: "TOP",
	});
	const member = await GuildMemberModel.findOne({
		userId: await userOf(A),
	}).lean();
	expect(String(member?.guildId)).toBe(String(top._id));
	expect(await GuildPendingModel.countDocuments()).toBe(0);

	// Answered already: it says so and changes nothing.
	expect((await answer(sim, "TOP", false)).body).toMatchObject({
		message: "You are already in [TOP] Top Players.",
		status: "gone",
	});
	expect((await answer(sim, "TWO", true)).body).toMatchObject({
		message:
			"You are in another guild now, so the invite from [TWO] Second Guild is closed.",
		status: "gone",
	});
	expect(await GuildMemberModel.countDocuments()).toBe(1);
});

test("decline closes the invite and starts the website's cooldown", async () => {
	const sim = await twoPlayers();
	const top = await makeGuild("TOP", "Top Players");
	await invite(top._id);

	expect((await answer(sim, "TOP", false)).body).toMatchObject({
		message: "You declined the invite from [TOP] Top Players.",
		status: "declined",
	});
	expect(await GuildPendingModel.countDocuments()).toBe(0);
	expect(await GuildMemberModel.countDocuments()).toBe(0);
	expect(
		await GuildInviteLogModel.countDocuments({
			guildId: top._id,
			kind: "declined",
		})
	).toBe(1);
	expect((await answer(sim, "TOP", true)).body).toMatchObject({
		message: "You already declined the invite from [TOP] Top Players.",
		status: "gone",
	});
});

test("a lapsed or withdrawn invite and a gone guild say so", async () => {
	const sim = await twoPlayers();
	// An open guild: accepting a closed invite must not join it anyway.
	const top = await makeGuild("TOP", "Top Players", { joinMode: "open" });
	await invite(top._id, -1000);
	expect((await answer(sim, "TOP", true)).body).toMatchObject({
		message: "The invite from [TOP] Top Players has lapsed.",
		status: "gone",
	});
	await GuildPendingModel.deleteMany({});
	expect((await answer(sim, "TOP", true)).body).toMatchObject({
		message: "The invite from [TOP] Top Players was withdrawn or has lapsed.",
		status: "gone",
	});
	await GuildModel.deleteMany({});
	expect((await answer(sim, "TOP", true)).body).toMatchObject({
		message: "The guild [TOP] no longer exists.",
		status: "gone",
	});
	expect(await GuildMemberModel.countDocuments()).toBe(0);
});

test("a full guild is refused in the website's words, a ban refuses all", async () => {
	const sim = await twoPlayers();
	const top = await makeGuild("TOP", "Top Players", { memberCount: 1000 });
	await invite(top._id);
	const full = (await answer(sim, "TOP", true)).body;
	expect(full.status).toBe("refused");
	expect(full.message).toStartWith("This guild already has");

	await BanModel.create({ permanent: true, steamId: A });
	const banned = (await answer(sim, "TOP", false)).body;
	expect(banned.status).toBe("banned");
	expect(banned.message).toContain("titan.tf/banned");
	expect(await GuildPendingModel.countDocuments()).toBe(1);
});

test("only the server the player is on may ask or answer", async () => {
	const sim = await twoPlayers();
	const top = await makeGuild("TOP", "Top Players");
	await invite(top._id);
	const other = await createSimServer(app);
	expect((await list(other)).status).toBe(403);
	expect((await answer(other, "TOP", true)).status).toBe(403);
	expect((await list(sim, C)).status).toBe(403);
	// A tag no guild can have is a bad request, not a lookup.
	expect((await answer(sim, "TOO LONG", true)).status).toBe(400);
	expect(await GuildPendingModel.countDocuments()).toBe(1);
});

test("a closed invite bumps the player's social section", async () => {
	await twoPlayers();
	const userId = await userOf(A);
	const touched = await applyChanges([
		{
			_id: { rev: 1 },
			clusterTime: new mongoose.mongo.Timestamp({ i: 1, t: 1_900_000_000 }),
			documentKey: { _id: new mongoose.Types.ObjectId() },
			fullDocumentBeforeChange: { userId },
			ns: { coll: "guild_pending" },
			operationType: "delete",
		},
	]);
	expect(touched).toBe(1);
	const revs = await GamePlayerRevModel.findOne({ steamId: A }).lean();
	expect(Object.keys(revs?.revs ?? {})).toContain("social");
});
