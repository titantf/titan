// Mission pools on the staff pages: who made a mission, what a server last
// said about its missions, and the warnings, for one server and for a draft
// before it is saved.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type {
	ListedMission,
	MissionPool,
	MissionPoolCheck,
	MissionPoolCheckBody,
	ServerMissionList,
} from "@hype/contracts/staff-mission-pools";

import {
	buildApp,
	connect,
	db,
	disconnect,
	freshData,
	PLAYER_ID,
	send,
} from "./maps-commands.testing";

const { missionsForServer, recordMissionLoad } = await import(
	"../../../services/servers/mission-pools/game-read"
);
const { READ_ONLY_STAFF_ROUTES } = await import("../../../lib/staff-audit");
const { actionClassOf } = await import("../../../lib/critical-actions");
const {
	GameServerModel,
	MapPoolModel,
	MapPoolServerModel,
	MissionPoolModel,
	mongoose,
	ServerMissionModel,
} = db;
const admin = buildApp("admin");
const mod = buildApp("mod");
const BASE = "/admin/mission-pools";
const MAP = "mvm_alps";
const SIEGE = "mvm_alps_int_siege_of_the_week";
const SOLO = "mvm_alps_int_solo_one_mann_army";
const MADE = "mvm_alps_adv_made_by_player";

beforeAll(connect, 60_000);
beforeEach(freshData);
afterAll(disconnect);

const entry = (mission: string, on = true, map = MAP) => ({
	map,
	mission,
	on,
	weight: 1,
});

/** A game server named `alias`, with a map pool when `maps` is there. */
async function addServer(alias: string, maps?: string[]) {
	const { _id } = await GameServerModel.create({
		address: `${alias.toLowerCase().replace(" ", "-")}.example.com:27015`,
		alias,
		region: "SEA",
	});
	if (maps) {
		const pool = await MapPoolModel.create({
			maps: maps.map((map) => ({ map })),
			name: alias,
		});
		await MapPoolServerModel.create({ poolId: pool._id, serverId: _id });
	}
	return String(_id);
}

/** A mission of the test player that needs rafmod. */
const storeMission = () =>
	ServerMissionModel.create({
		bytes: 5,
		label: "Made By Player",
		makerId: PLAYER_ID,
		map: MAP,
		name: MADE,
		needsRafmod: true,
		popfile: "pop\n\n",
		sha256: "a".repeat(64),
		source: "maker",
		tier: "advanced",
		waves: 1,
	});

/** The server's report: no nav file on the map, no rafmod, files missing. */
const report = (serverId: string, hash: string | null, missing: string[]) =>
	recordMissionLoad(new mongoose.Types.ObjectId(serverId), {
		hash,
		installedOff: 3,
		map: MAP,
		missing,
		missingCount: missing.length,
		nav: false,
		offered: 2,
		playable: 9,
		rafmod: false,
	});

async function read<T>(path: string): Promise<T> {
	const res = await send(mod, "GET", path);
	expect({ path, status: res.status }).toEqual({ path, status: 200 });
	return (await res.json()) as T;
}

const finalOf = (serverId: string) =>
	read<ServerMissionList>(`${BASE}/final?serverId=${serverId}`);

async function check(body: Partial<MissionPoolCheckBody>) {
	const res = await send(admin, "POST", `${BASE}/check`, {
		entries: [],
		forAll: false,
		serverIds: [],
		templateIds: [],
		...body,
	});
	expect(res.status).toBe(200);
	const { warnings } = (await res.json()) as MissionPoolCheck;
	return warnings;
}

const kinds = (warnings: MissionPoolCheck["warnings"]) =>
	warnings.map((warning) => warning.kind);

test("the list names the player who made a mission", async () => {
	await storeMission();
	const { items } = await read<{ items: ListedMission[] }>("/admin/missions");
	const maker = (name: string) => items.find((m) => m.name === name)?.maker;
	expect(maker(MADE)).toBe("Requester");
	expect(maker(SIEGE)).toBeNull();
});

test("the final list has the last report and what does not play", async () => {
	const server = await addServer("Alps");
	expect((await finalOf(server)).load).toBeNull();

	await storeMission();
	await MissionPoolModel.create({
		entries: [entry(SIEGE), entry(MADE), entry("mvm_alps_int_was_pulled")],
		name: "Own",
		serverIds: [server],
	});
	await report(server, "0".repeat(16), [SIEGE, MADE]);
	const waiting = await finalOf(server);
	expect(waiting.load).toEqual({
		at: expect.any(String),
		current: false,
		installedOff: 3,
		map: MAP,
		missing: [SIEGE, MADE],
		missingCount: 2,
		offered: 2,
		playable: 9,
		rafmod: false,
	});
	expect(kinds(waiting.warnings)).toEqual(["nav", "file", "rafmod", "gone"]);
	// The server has not fetched the maker's file yet, so it is not missing.
	const fileText = ({ warnings }: ServerMissionList) =>
		warnings.find((warning) => warning.kind === "file")?.text ?? "";
	expect(fileText(waiting)).toContain(SIEGE);
	expect(fileText(waiting)).not.toContain(MADE);

	const { hash } = await missionsForServer(server);
	await report(server, hash, [SIEGE, MADE]);
	const current = await finalOf(server);
	expect(current.load?.current).toBe(true);
	expect(fileText(current)).toContain(MADE);
});

describe("check before saving", () => {
	test("stores nothing, writes no log row and does not ask who you are", async () => {
		const server = await addServer("Alps", [MAP]);
		expect(
			await check({ entries: [entry(SIEGE)], serverIds: [server] })
		).toEqual([]);
		expect(await MissionPoolModel.countDocuments({})).toBe(0);
		const path = "/api/servers/admin/mission-pools/check";
		expect(READ_ONLY_STAFF_ROUTES.has(`POST ${path}`)).toBe(true);
		expect(actionClassOf("POST", path)).toBe("routine");
	});

	test("one warning for the same thing on more servers", async () => {
		const serverIds = [
			await addServer("Decoy 1", ["mvm_decoy"]),
			await addServer("Decoy 2", ["mvm_decoy"]),
		];
		await addServer("Alps", [MAP]);
		const warnings = await check({ entries: [entry(SIEGE)], serverIds });
		expect(warnings).toEqual([
			{ kind: "map", map: MAP, text: expect.stringContaining(SIEGE) },
		]);
		expect(warnings[0]?.text).toContain("Decoy 1, Decoy 2");
	});

	test("only what the draft adds to the saved pool", async () => {
		const server = await addServer("Decoy", ["mvm_decoy"]);
		const res = await send(admin, "POST", BASE, {
			entries: [entry(SIEGE)],
			name: "A",
		});
		const { id: poolId } = (await res.json()) as MissionPool;
		await MissionPoolModel.updateOne(
			{ _id: poolId },
			{ $set: { serverIds: [server] } }
		);
		const saved = { poolId, serverIds: [server] };
		expect(await check({ ...saved, entries: [entry(SIEGE)] })).toEqual([]);
		const [added] = await check({
			...saved,
			entries: [entry(SIEGE), entry(SOLO)],
		});
		expect(added?.text).toContain(SOLO);
		expect(added?.text).not.toContain(SIEGE);
	});

	test("a pool for all: a map with nothing on, a map on no server", async () => {
		await addServer("Alps", [MAP]);
		await addServer("Decoy", ["mvm_decoy"]);
		await storeMission();
		await MissionPoolModel.create({
			entries: [entry(SIEGE), entry("mvm_decoy", true, "mvm_decoy")],
			forAll: true,
			name: "All",
		});
		const pool = await MissionPoolModel.findOne().lean();
		const poolId = String(pool?._id);
		const warnings = await check({
			entries: [
				entry(SIEGE),
				entry(MADE),
				entry("mvm_decoy", false, "mvm_decoy"),
				entry("mvm_mannworks", true, "mvm_mannworks"),
			],
			forAll: true,
			poolId,
		});
		expect(warnings.map(({ kind, map }) => [kind, map])).toEqual([
			["map", "mvm_mannworks"],
			["empty", "mvm_decoy"],
		]);
		expect(warnings[1]?.text).toContain("Decoy");
		// Left out of the pool, a map plays all its missions as well.
		expect(
			kinds(await check({ entries: [entry(SIEGE)], forAll: true, poolId }))
		).toEqual(["empty"]);
	});

	test("404 for a pool that is gone", async () => {
		const res = await send(admin, "POST", `${BASE}/check`, {
			entries: [],
			forAll: false,
			poolId: String(new mongoose.Types.ObjectId()),
			serverIds: [],
			templateIds: [],
		});
		expect(res.status).toBe(404);
	});
});
