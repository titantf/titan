// GET /api/game/v1/mvm/missions, its file route and the report: what a server
// may play from the pools that reach it, never an empty list, never a mission
// that left the global list, and the files titan keeps in parts.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
	MissionPoolModel,
	mongoose,
	ProfileModel,
	ServerMissionLoadModel,
	ServerMissionModel,
} from "@hype/db";
import {
	MISSION_FILE_PART_CHARS,
	MvmMissionFileResponse,
	type MvmMissionsReportBody,
	MvmMissionsResponse,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../../game/testing/setup";
import { createSimServer, type SimServer } from "../../game/testing/sim";
import { SHIPPED_MISSIONS } from "./lookup";
import { type MissionLayer, playedMissions } from "./resolve";

let app: App;
const PATH = "/mvm/missions";
const MAP = "mvm_alps";
const SIEGE = "mvm_alps_int_siege_of_the_week";
const SOLO = "mvm_alps_int_solo_one_mann_army";
const MADE = "mvm_alps_adv_made_by_player";
const PULLED = "mvm_alps_int_pulled_after_tests";
const FILE = `${"a".repeat(MISSION_FILE_PART_CHARS)}WaveSchedule\n{\n}\n`;
const FILE_SHA = createHash("sha256").update(FILE).digest("hex");

beforeAll(async () => {
	app = await setupGameTests();
}, 120_000);

beforeEach(clearGameDb);

const entry = (mission: string, on = true, weight = 1) => ({
	map: MAP,
	mission,
	on,
	weight,
});

async function listOf(sim: SimServer, have = "") {
	const res = await sim.request("GET", `${PATH}?have=${have}`);
	expect(res.status).toBe(200);
	return MvmMissionsResponse.parse(await res.json());
}

const alps = ({ missions }: MvmMissionsResponse) =>
	(missions ?? []).filter((mission) => mission.name.startsWith(`${MAP}_`));

const installedOnAlps = SHIPPED_MISSIONS.filter((m) => m.map === MAP).map(
	(m) => m.name
);

/** One mission with its file, made by a player with a profile. */
async function storeMission() {
	const makerId = new mongoose.Types.ObjectId();
	await ProfileModel.create({
		name: "Map Maker",
		steamId: "76561198000000042",
		userId: makerId,
	});
	await ServerMissionModel.create({
		bytes: FILE.length,
		label: "Made By Player",
		makerId,
		map: MAP,
		name: MADE,
		popfile: FILE,
		sha256: FILE_SHA,
		source: "maker",
		tier: "advanced",
		waves: 1,
	});
}

describe("playedMissions", () => {
	const names = (layers: MissionLayer[]) =>
		playedMissions(SHIPPED_MISSIONS, layers).map((mission) => mission.name);
	const all = SHIPPED_MISSIONS.map((mission) => mission.name);

	test("no pool, an empty pool and a pool with all off play every mission", () => {
		const off = SHIPPED_MISSIONS.map(({ map, name }) => ({
			map,
			mission: name,
			on: false,
			weight: 1,
		}));
		expect(names([])).toEqual(all);
		expect(names([{ entries: [], scope: "global" }])).toEqual(all);
		expect(names([{ entries: off, scope: "global" }])).toEqual(all);
	});

	test("a pool with one mission of a map leaves the other maps alone", () => {
		const played = names([{ entries: [entry(SIEGE)], scope: "global" }]);
		expect(played.filter((name) => installedOnAlps.includes(name))).toEqual([
			SIEGE,
		]);
		expect(played).toHaveLength(all.length - installedOnAlps.length + 1);
	});

	test("an entry from before a rename still means its mission", () => {
		const old = {
			map: "mvm_aeon_a16",
			mission: "mvm_aeon_a16_rottenburg_int",
			on: true,
			weight: 7,
		};
		expect(
			playedMissions(SHIPPED_MISSIONS, [
				{ entries: [old], scope: "global" },
			]).find((mission) => mission.weight === 7)?.name
		).toBe("mvm_aeon_a16_int_rottenburg");
	});
});

describe("GET /mvm/missions", () => {
	test("needs a server key", async () => {
		for (const path of [PATH, `${PATH}/file?name=${MADE}`]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
			expect((await app.request(`/api/game/v1${path}`)).status).toBe(401);
		}
	});

	test("every installed mission without a pool; nothing twice", async () => {
		const sim = await createSimServer(app);
		const list = await listOf(sim);
		expect(list.missions).toHaveLength(SHIPPED_MISSIONS.length);
		expect(alps(list)[0]).toMatchObject({
			label: null,
			maker: null,
			sha256: null,
			weight: 1,
		});
		expect(await listOf(sim, list.hash)).toEqual({
			hash: list.hash,
			missions: null,
		});
	});

	test("the pools of the server, the maker, and nothing that was pulled", async () => {
		const sim = await createSimServer(app);
		const other = await createSimServer(app);
		await storeMission();
		await MissionPoolModel.create([
			{
				entries: [entry(SIEGE, true, 4), entry(SOLO), entry(PULLED)],
				forAll: true,
				name: "All",
			},
			{
				entries: [entry(MADE), entry(SOLO, false)],
				name: "Own",
				serverIds: [sim.serverId],
			},
		]);
		const own = await listOf(sim);
		expect(alps(own)).toEqual([
			{ label: null, maker: null, name: SIEGE, sha256: null, weight: 4 },
			{
				label: "Made By Player",
				maker: "Map Maker",
				name: MADE,
				sha256: FILE_SHA,
				weight: 1,
			},
		]);
		const theirs = await listOf(other);
		expect(alps(theirs).map((m) => m.name)).toEqual([SIEGE, SOLO]);
		expect(theirs.hash).not.toBe(own.hash);
	});
});

describe("GET /mvm/missions/file", () => {
	const part = (sim: SimServer, name: string, n: number) =>
		sim.request("GET", `${PATH}/file?name=${name}&part=${n}`);

	test("the parts make the file; other names and parts are 404", async () => {
		const sim = await createSimServer(app);
		await storeMission();
		const [first, second] = await Promise.all(
			[1, 2].map(async (n) =>
				MvmMissionFileResponse.parse(
					await (await part(sim, MADE.toUpperCase(), n)).json()
				)
			)
		);
		expect(first).toMatchObject({
			bytes: FILE.length,
			name: MADE,
			part: 1,
			parts: 2,
			sha256: FILE_SHA,
		});
		expect(`${first?.text}${second?.text}`).toBe(FILE);
		expect((await part(sim, MADE, 3)).status).toBe(404);
		expect((await part(sim, SIEGE, 1)).status).toBe(404);
	});
});

describe("POST /mvm/missions/report", () => {
	const report = (over: Partial<MvmMissionsReportBody> = {}) => ({
		hash: null,
		installedOff: 0,
		map: "mvm_Alps",
		missing: ["", SIEGE],
		missingCount: 1,
		nav: false,
		offered: 5,
		playable: 40,
		rafmod: false,
		...over,
	});

	test("one row per server; it remembers maps without a nav file", async () => {
		const sim = await createSimServer(app);
		const send = async (over: Partial<MvmMissionsReportBody> = {}) =>
			(await sim.request("POST", `${PATH}/report`, report(over))).status;
		const row = () =>
			ServerMissionLoadModel.findOne({ serverId: sim.serverId }).lean();

		expect(await send()).toBe(200);
		expect(await row()).toMatchObject({
			hash: null,
			map: "mvm_Alps",
			missing: [SIEGE],
			noNav: ["mvm_alps"],
			playable: 40,
		});
		expect(await send({ map: "mvm_decoy", nav: true })).toBe(200);
		expect((await row())?.noNav).toEqual(["mvm_alps"]);
		expect(await send({ nav: true })).toBe(200);
		expect((await row())?.noNav).toEqual([]);
		expect(await ServerMissionLoadModel.countDocuments({})).toBe(1);
		expect(await send({ hash: "not a hash" })).toBe(400);
	});
});
