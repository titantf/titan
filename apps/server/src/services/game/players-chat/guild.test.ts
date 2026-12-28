// The guild menu (#1936): the members who play now and where, hidden members,
// the week's contracts, no guild with and without invites, and the presence
// rule.
import { beforeAll, beforeEach, expect, test } from "bun:test";

import { GUILD_COLORS, GUILD_EMBLEMS } from "@hype/contracts/guilds-limits";
import {
	ContractModel,
	ContractTaskModel,
	GuildMemberModel,
	GuildModel,
	GuildPendingModel,
	ProfileModel,
} from "@hype/db";
import type { GameGuildResponse } from "@hype/game-contract";

import type { App } from "../../../app";
import { pickGuildContract } from "../../guilds/contracts";
import { setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import { A, B, C, getJson, resetPlayersChat } from "./testing";

const DAY_MS = 86_400_000;

let app: App;

beforeAll(async () => {
	app = await setupGameTests([
		"Contract",
		"ContractTask",
		"Guild",
		"GuildContractWeek",
		"GuildMember",
		"GuildPending",
	]);
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
});

/** A server with these players on it. */
async function serverWith(
	players: readonly (readonly [steamId: string, name: string])[],
	extraPlayers = 0
): Promise<SimServer> {
	const sim = await createSimServer(app);
	for (const [steamId, name] of players) {
		sim.connect(steamId, name);
	}
	await sim.heartbeat(extraPlayers);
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

/** A guild of these players; the first one owns it. */
async function makeGuild(steamIds: readonly string[]) {
	const [owner = ""] = steamIds;
	const guild = await GuildModel.create({
		color: GUILD_COLORS[0],
		emblem: GUILD_EMBLEMS[0],
		joinMode: "invite",
		memberCount: steamIds.length,
		name: "Top Players",
		nameKey: "top players",
		ownerId: await userOf(owner),
		tag: "TOP",
	});
	await GuildMemberModel.insertMany(
		await Promise.all(
			steamIds.map(async (steamId) => ({
				guildId: guild._id,
				joinedAt: new Date(Date.now() - 7 * DAY_MS),
				rank: steamId === owner ? "owner" : "member",
				steamId,
				userId: await userOf(steamId),
			}))
		)
	);
	return guild;
}

const read = (sim: SimServer, steamId = A) =>
	getJson<GameGuildResponse>(sim, `/players/${steamId}/guild`);

test("lists the other members who play now, with their server", async () => {
	const sim = await serverWith([
		[A, "Alpha"],
		[C, "Charlie"],
	]);
	const other = await serverWith([[B, "Bravo"]], 4);
	await makeGuild([A, B, C]);

	const { body, status } = await read(sim);
	expect(status).toBe(200);
	expect(body.guild).toEqual({ name: "Top Players", tag: "TOP" });
	expect(body.invites).toEqual([]);
	// The one to join comes first; the player is not in the list.
	expect(body.playing).toMatchObject([
		{
			full: false,
			here: false,
			locked: false,
			name: "Bravo",
			players: 5,
			serverId: String(other.serverId),
			slots: 32,
		},
		{ here: true, name: "Charlie", serverId: String(sim.serverId) },
	]);
	expect(body.playing[0]?.serverName).not.toBe("");
});

test("a member on a full server is marked", async () => {
	const sim = await serverWith([[A, "Alpha"]]);
	await serverWith([[B, "Bravo"]], 31);
	await makeGuild([A, B]);
	expect((await read(sim)).body.playing).toMatchObject([
		{ full: true, name: "Bravo" },
	]);
});

test("nobody else plays: an empty list; a stranger is never in it", async () => {
	const sim = await serverWith([
		[A, "Alpha"],
		[C, "Charlie"],
	]);
	await makeGuild([A]);
	const { body } = await read(sim);
	expect(body.guild?.tag).toBe("TOP");
	expect(body.playing).toEqual([]);
	expect(body.contracts).toEqual([]);
});

test("a member with a private profile is not in the list", async () => {
	const sim = await serverWith([[A, "Alpha"]]);
	await serverWith([
		[B, "Bravo"],
		[C, "Charlie"],
	]);
	await makeGuild([A, B, C]);
	await ProfileModel.updateOne(
		{ steamId: B },
		{ $set: { "settings.privateProfile": true } }
	);
	const { body } = await read(sim);
	expect(body.playing.map((mate) => mate.name)).toEqual(["Charlie"]);
	expect(JSON.stringify(body)).not.toContain("Bravo");
});

test("this week's contracts come with their progress", async () => {
	const sim = await serverWith([[A, "Alpha"]]);
	const guild = await makeGuild([A]);
	const contract = await ContractModel.create({
		enabled: true,
		name: "Guild job",
	});
	await ContractTaskModel.create({
		contractId: contract._id,
		description: "Kills",
		goal: 10,
	});
	const week = await pickGuildContract(
		{ id: String(await userOf(A)), name: "Alpha", steamId: A },
		guild.tag,
		String(contract._id)
	);
	expect((await read(sim)).body.contracts).toEqual([
		{
			completed: false,
			goal: week.contracts[0]?.goal as number,
			name: "Guild job",
			pinned: false,
			progress: 0,
			taken: 0,
			takesMax: 3,
		},
	]);
});

test("without a guild: the open invites, or none", async () => {
	const sim = await serverWith([
		[A, "Alpha"],
		[B, "Bravo"],
	]);
	const empty = {
		contracts: [],
		guild: null,
		invites: [],
		playing: [],
	};
	expect((await read(sim)).body).toEqual(empty);

	const guild = await makeGuild([B]);
	const expiresAt = new Date(Date.now() + DAY_MS);
	await GuildPendingModel.create({
		byId: await userOf(B),
		expiresAt,
		guildId: guild._id,
		kind: "invite",
		steamId: A,
		userId: await userOf(A),
	});
	expect((await read(sim)).body).toEqual({
		...empty,
		invites: [
			{
				by: "Bravo",
				expiresAt: Math.floor(expiresAt.getTime() / 1000),
				name: "Top Players",
				tag: "TOP",
			},
		],
	});
});

test("only for a player who is on the calling server", async () => {
	const sim = await serverWith([[A, "Alpha"]]);
	await serverWith([[B, "Bravo"]]);
	expect((await read(sim, B)).status).toBe(403);
});
