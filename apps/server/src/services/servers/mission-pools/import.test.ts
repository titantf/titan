// The first mission pool for all servers (#1488): made once, with every
// installed mission on, and no server plays anything else because of it.
import {
	afterAll,
	beforeAll,
	beforeEach,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { missionEntriesProblem } from "@hype/contracts/staff-mission-pools";
import {
	GameServerModel,
	MissionPoolModel,
	MissionPoolVersionModel,
	mongoose,
	ServerLogModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";
import { missionsForServer } from "./game-read";
import { importMissionPoolOnce, MISSION_POOL_IMPORT_ID } from "./import";
import { SHIPPED_MISSIONS } from "./lookup";

setDefaultTimeout(60_000);

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
	await MissionPoolModel.init();
});

beforeEach(async () => {
	await clearTestDatabase();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

const marker = () =>
	mongoose.connection
		.collection<{ _id: string; poolId: string | null }>("data_migrations")
		.findOne({ _id: MISSION_POOL_IMPORT_ID });

test("every installed mission, once, and nothing else plays", async () => {
	const server = await GameServerModel.create({
		address: "203.0.113.7:27015",
		region: "SEA",
	});
	const before = await missionsForServer(String(server._id));

	const result = await importMissionPoolOnce();
	expect(result?.missions).toBe(SHIPPED_MISSIONS.length);
	const pools = await MissionPoolModel.find().lean();
	expect(pools).toHaveLength(1);
	expect(pools[0]).toMatchObject({
		forAll: true,
		name: "All servers",
		revision: 1,
	});
	expect(String(pools[0]?._id)).toBe(result?.poolId ?? "");
	expect(pools[0]?.entries.every((e) => e.on && e.weight === 1)).toBe(true);
	// Staff can save it as it is.
	expect(missionEntriesProblem(pools[0]?.entries ?? [])).toBeNull();
	expect(await missionsForServer(String(server._id))).toEqual(before);

	expect(await MissionPoolVersionModel.countDocuments({})).toBe(1);
	const logs = await ServerLogModel.find().lean();
	expect(logs.map((log) => log.message)).toEqual([
		expect.stringContaining("created mission pool All servers"),
	]);
	expect((await marker())?.poolId).toBe(result?.poolId ?? "");

	// Deleted by staff, it stays away.
	await MissionPoolModel.deleteMany({});
	expect(await importMissionPoolOnce()).toBeNull();
	expect(await MissionPoolModel.countDocuments({})).toBe(0);
});

test("a pool for all that staff made stays the only one", async () => {
	await MissionPoolModel.create({ forAll: true, name: "Ours" });
	expect(await importMissionPoolOnce()).toEqual({ missions: 0, poolId: null });
	expect(await MissionPoolModel.countDocuments({})).toBe(1);
	expect(await ServerLogModel.countDocuments({})).toBe(0);
	expect(await marker()).not.toBeNull();
});

test("a pool that has the name already does not stop it", async () => {
	await MissionPoolModel.create({ name: "all servers" });
	await importMissionPoolOnce();
	const pool = await MissionPoolModel.findOne({ forAll: true }).lean();
	expect(pool?.name).toBe("All servers 2");
});
