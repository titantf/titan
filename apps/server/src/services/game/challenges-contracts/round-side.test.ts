// Who is in the round, on the API's side (titantf/titan#1747): progress of a
// player who spent it outside the round is refused, whatever the server sends.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
	GameQuestDefModel,
	GameQuestStateModel,
	GameServerModel,
	PlayerQuestModel,
	ProfileModel,
	QuestModel,
	ServerLiveModel,
} from "@hype/db";
import type { LawFilter } from "@hype/game-contract";

import type { App } from "../../../app";
import { seedLive } from "../../servers/live-state/testing";
import { teamReports, wasElsewhere } from "../core/batch-teams";
import { countsOnOtherSide } from "../core/round-codes";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import { modesOfMap, roundPlace } from "./round-side";
import { mapAt } from "./session-map";

const RED = 2;
const BLU = 3;
const PLAYER = "76561198000004747";
const at = (map: string, tags: string[] = []) => roundPlace({ map, tags });

// The game sees both names on a community map (titan-modes/names.sp, #5180).
test("a task for VS Saxton Hale fits every map of it", () => {
	const ids = (map: string) => modesOfMap(map).map((mode) => mode.id);
	expect(ids("vsh_silo_park_b1")).toEqual(["freakfortress", "official-vsh"]);
	expect(ids("vsh_skirmish")).toEqual(["official-vsh"]);
	expect(ids("vsh_dr_test")).toEqual(["deathrun"]);
	expect(ids("ff2_military")).toEqual(["freakfortress"]);
});

describe("which team plays the round", () => {
	test("RED, by the map when no tag names the mode", () => {
		for (const map of [
			"ff2_military",
			"vsh_skirmish",
			"vsh_dr_test",
			"dr_bank",
			"hidden_test",
			"mvm_decoy",
			"mvm_ma_lab",
		]) {
			expect(at(map)).toEqual({ other: "blue", slender: false });
		}
		expect(at("slender_claustrophobia")).toEqual({
			other: "blue",
			slender: true,
		});
	});

	test("RED on an MvM server, BLU on a bowling map", () => {
		expect(at("mvm_decoy", ["mvm"])?.other).toBe("blue");
		expect(at("", ["mvm"])?.other).toBe("blue");
		expect(at("bowl_alley")?.other).toBe("red");
	});

	// The players are on RED or BLU there, and only the game server knows which.
	test("not known on Attack on Teufort's maps (#3601)", () => {
		expect(at("pl_upward", ["mvm"])).toBeNull();
		expect(at("koth_harvest_final", ["attack-on-teufort"])).toBeNull();
	});

	test("a Dustbowl map is no bowling map", () => {
		expect(at("cp_dustbowl_infinity")).toBeNull();
		expect(at("szf_dustbowl_b2")).toBeNull();
		expect(at("slender_dustbowl_b2a")).toEqual({
			other: "blue",
			slender: true,
		});
	});

	test("both teams elsewhere, also where one hunts the other", () => {
		for (const map of [
			"pl_upward",
			"koth_harvest_final",
			"ph_farm",
			"jb_x",
			"",
		]) {
			expect(at(map)).toBeNull();
		}
		expect(at("pl_upward", ["idle"])).toBeNull();
	});
});

describe("what counts from the other side", () => {
	const boss = { other: "blue", slender: false } as const;
	const waits = { other: "blue", slender: true } as const;

	test("a rule that names that team alone", () => {
		expect(countsOnOtherSide({ code: "win_round" }, boss)).toBe(false);
		expect(
			countsOnOtherSide({ code: "win_round", teams: ["blue"] }, boss)
		).toBe(true);
		expect(
			countsOnOtherSide({ code: "win_round", teams: ["blue", "red"] }, boss)
		).toBe(false);
	});

	test("time played as the boss, not while waiting in Slender Fortress", () => {
		expect(countsOnOtherSide({ code: "play_time" }, boss)).toBe(true);
		expect(countsOnOtherSide({ code: "play_time" }, waits)).toBe(false);
	});

	test("the end of a round, and what is no part of one", () => {
		for (const code of ["play_round", "top_damage_top3", "finish_job_lvl2"]) {
			expect(countsOnOtherSide({ code }, waits)).toBe(true);
		}
		expect(countsOnOtherSide({ code: "outlive" }, waits)).toBe(false);
	});
});

describe("team changes in a batch", () => {
	const window = { from: new Date(100_000), to: new Date(115_000) };
	const told = (...moves: [at: number, team: number][]) =>
		moves.map(([occurredAt, team]) => ({
			occurredAt,
			payload: { action: "update", steamId: PLAYER, team },
			type: "server.player",
		}));
	const elsewhere = (...moves: [at: number, team: number][]) =>
		wasElsewhere(teamReports(told(...moves)).get(PLAYER) ?? [], BLU, window);

	test("only those before the last point matter", () => {
		expect(elsewhere()).toBe(false);
		expect(elsewhere([110, RED])).toBe(true);
		expect(elsewhere([90, RED])).toBe(true);
		expect(elsewhere([120, RED])).toBe(false);
		// Back on BLU before the first point.
		expect(elsewhere([95, BLU], [80, RED])).toBe(false);
		// RED until the middle of the window.
		expect(elsewhere([90, RED], [105, BLU])).toBe(true);
	});

	test("a heartbeat tells them too, a leave does not", () => {
		const reports = teamReports([
			{
				occurredAt: 110,
				payload: { playerList: [{ steamId: PLAYER, team: RED }, null] },
				type: "server.heartbeat",
			},
			{
				occurredAt: 111,
				payload: { action: "leave", steamId: PLAYER, team: 0 },
				type: "server.player",
			},
			{ occurredAt: 112, payload: null, type: "server.player" },
		]);
		expect(reports.get(PLAYER)).toEqual([{ at: 110, team: RED }]);
	});
});

const MINUTE_MS = 60_000;
const TOP3: LawFilter = {
	gamemodes: { any: ["Slender Fortress"] },
	placement: { alive: 3, scope: "my" },
	self: { state: "alive" },
	v: 1,
};

let app: App;
let legacyId = 17_470;

beforeAll(async () => {
	app = await setupGameTests(["PlayerQuest", "Quest", "ServerLive"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

/** Hold a daily contract at 0 of 1 on a Slender map and let the server send 1. */
async function sendOne(
	code: string,
	filter: LawFilter,
	team: number,
	teamSince: Date,
	{
		joined = "slender_claustrophobia",
		movedTo,
		played = joined,
	}: {
		/** The map the player joined on. */
		joined?: string;
		/** The team the server tells in the same batch as the points. */
		movedTo?: number;
		/** The map running now, since long ago. */
		played?: string;
	} = {}
) {
	const sim = await createSimServer(app);
	const server = await GameServerModel.findByIdAndUpdate(sim.serverId, {
		$set: { tags: [] },
	});
	sim.map = joined;
	sim.connect(PLAYER);
	await sim.flush();
	const profile = await ProfileModel.findOne({ steamId: PLAYER }).lean();
	await GameQuestStateModel.updateOne(
		{ userId: profile?.userId },
		{ $set: { lastDropAt: new Date(), steamId: PLAYER } },
		{ upsert: true }
	);
	legacyId += 1;
	const quest = await QuestModel.create({
		description: "Place Top 3 in Slender Fortress",
		enabled: true,
		filter,
		legacyId,
		points: 5,
		reward: 5,
	});
	await GameQuestDefModel.create({
		code,
		questId: quest._id,
		retired: false,
		type: "PvP",
	});
	const held = await PlayerQuestModel.create({
		progress: 0,
		questId: quest._id,
		receivedAt: new Date(Date.now() - MINUTE_MS),
		status: 0,
		steamId: PLAYER,
		userId: profile?.userId,
	});
	if (!server) {
		throw new Error("no server");
	}
	sim.mapChange(played);
	await seedLive(server._id, {
		map: sim.map,
		playerList: [
			{
				class: 1,
				name: "Player",
				score: 0,
				sessionTime: 0,
				steamId: PLAYER,
				team,
			},
		],
		players: 1,
	});
	await ServerLiveModel.updateOne(
		{ "playerList.steamId": PLAYER, serverId: server._id },
		{
			$set: {
				"playerList.$.teamAt": teamSince,
				...(played !== joined && { mapSince: teamSince }),
			},
		}
	);
	if (movedTo !== undefined) {
		sim.emit("server.player", null, {
			action: "update",
			class: 1,
			name: "Player",
			score: 0,
			steamId: PLAYER,
			team: movedTo,
		});
	}
	sim.counter(PLAYER, `quest:${held._id}`, 1);
	sim.flushCounters(PLAYER);
	await sim.flush();
	const after = await PlayerQuestModel.findById(held._id).lean();
	return after?.progress;
}

describe("a Slender Fortress contract", () => {
	const longAgo = new Date(Date.now() - 60 * MINUTE_MS);
	const later = new Date(Date.now() + 60 * MINUTE_MS);

	test("Top 3 is refused for who waited on BLU all the time", async () => {
		expect(await sendOne("outlive", TOP3, BLU, longAgo)).toBe(0);
	});

	test("Top 3 counts for a RED player", async () => {
		expect(await sendOne("outlive", TOP3, RED, longAgo)).toBe(1);
	});

	test("who was caught a moment ago keeps what they did on RED", async () => {
		expect(await sendOne("outlive", TOP3, BLU, later)).toBe(1);
	});

	test("a move to RED in the same batch as the points counts", async () => {
		expect(await sendOne("outlive", TOP3, BLU, longAgo, { movedTo: RED })).toBe(
			1
		);
	});

	test("BLU told again in the same batch changes nothing", async () => {
		expect(await sendOne("outlive", TOP3, BLU, longAgo, { movedTo: BLU })).toBe(
			0
		);
	});

	test("playing the round counts for who is caught at its end", async () => {
		expect(await sendOne("play_round", { v: 1 }, BLU, longAgo)).toBe(1);
	});
});

describe("a kill on RED by who joined on a bowling map", () => {
	const longAgo = new Date(Date.now() - 60 * MINUTE_MS);
	const joined = "bowl_alley_rc1";

	test("is refused while that map runs", async () => {
		expect(await sendOne("kill", { v: 1 }, RED, longAgo, { joined })).toBe(0);
	});

	test("counts on the next map, without a reconnect", async () => {
		const played = "cp_badlands";
		expect(
			await sendOne("kill", { v: 1 }, RED, longAgo, { joined, played })
		).toBe(1);
	});
});

describe("the map progress was earned on", () => {
	const early = new Date(100_000);
	const later = new Date(200_000);
	const mapOf = async (joined: string, earned: Date, since: Date | null) => {
		const { serverId } = await createSimServer(app);
		const server = await GameServerModel.findById(serverId);
		if (!server) {
			throw new Error("no server");
		}
		await seedLive(server._id, { map: "cp_badlands" });
		await ServerLiveModel.updateOne(
			{ serverId: server._id },
			{ $set: { mapSince: since } }
		);
		return mapAt(server._id, joined, earned);
	};

	test("is the running map, once that one had begun", async () => {
		expect(await mapOf("bowl_alley_rc1", later, early)).toBe("cp_badlands");
		expect(await mapOf("CP_Badlands", early, later)).toBe("CP_Badlands");
	});

	test("is not known for a late event or an unknown start", async () => {
		expect(await mapOf("bowl_alley_rc1", early, later)).toBe("");
		expect(await mapOf("bowl_alley_rc1", later, null)).toBe("");
		expect(await mapOf("", later, early)).toBe("");
	});
});
