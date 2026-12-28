// Map pools: who may read and write them, what a save refuses, that nobody
// overwrites somebody else's save, servers, versions, and the staff log row of
// every change. The read of a game server: services/servers/map-pools.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { HELD_MAPS } from "@hype/contracts/held-maps";
import {
	type MapPool,
	type MapPoolCatalog,
	type MapPoolList,
	type MapPoolVersionList,
	missionsOf,
} from "@hype/contracts/staff-map-pools";

import {
	buildApp,
	connect,
	db,
	disconnect,
	errorCode,
	freshData,
	logMessages,
	STAFF_STEAM,
	send,
} from "./maps-commands.testing";

const {
	GameServerModel,
	MapPoolModel,
	MapPoolServerModel,
	MapPoolVersionModel,
	NewMapModel,
} = db;
const admin = buildApp("admin");
const mod = buildApp("mod");
const BASE = "/admin/map-pools";
const ALPS_OFF = "mvm_alps_int_siege_of_the_week";
const someId = String(new db.mongoose.Types.ObjectId());

beforeAll(connect, 60_000);
beforeEach(freshData);
afterAll(disconnect);

const entry = (map: string, offMissions: string[] = [], group = "") => ({
	group,
	map,
	offMissions,
});

async function createPool(name: string, maps = [entry("mvm_alps")]) {
	const res = await send(admin, "POST", BASE, { maps, name });
	expect(res.status).toBe(201);
	return (await res.json()) as MapPool;
}

const read = async (id: string) =>
	(await (await send(mod, "GET", `${BASE}/${id}`)).json()) as MapPool;

const addServer = async (address: string) =>
	String((await GameServerModel.create({ address, region: "SEA" }))._id);

describe("roles", () => {
	const WRITES: [string, string, unknown?][] = [
		["POST", BASE, { name: "MvM" }],
		["PATCH", `${BASE}/${someId}`, { name: "MvM", revision: 1 }],
		["DELETE", `${BASE}/${someId}`],
		["PUT", `${BASE}/${someId}/servers`, { serverIds: [] }],
		["POST", `${BASE}/${someId}/restore`, { revision: 2, version: 1 }],
	];
	const READS = [
		BASE,
		`${BASE}/catalog`,
		`${BASE}/${someId}`,
		`${BASE}/${someId}/versions`,
	];

	for (const role of ["user", "mod"]) {
		test(`${role} cannot change a pool`, async () => {
			const app = buildApp(role);
			for (const [method, path, body] of WRITES) {
				// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
				const res = await send(app, method, path, body);
				expect({ method, path, status: res.status }).toEqual({
					method,
					path,
					status: 403,
				});
			}
			expect(await MapPoolModel.countDocuments({})).toBe(0);
			expect(await logMessages()).toEqual([]);
		});
	}

	test("a player cannot read them, a mod can", async () => {
		const user = buildApp("user");
		for (const path of READS) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
			expect((await send(user, "GET", path)).status).toBe(403);
			expect((await send(mod, "GET", path)).status).not.toBe(403);
		}
	});
});

describe("create and edit", () => {
	test("a map can sit in two groups, but once in each", async () => {
		const pool = await createPool("Multi-Mod", [
			entry("cp_dustbowl", [], "Adventure Classics"),
			entry("cp_dustbowl", [], "Control Points"),
			entry("pl_upward"),
		]);
		expect(pool.maps.map((m) => [m.group, m.map])).toEqual([
			["Adventure Classics", "cp_dustbowl"],
			["Control Points", "cp_dustbowl"],
			["", "pl_upward"],
		]);
		const twice = await send(admin, "POST", BASE, {
			maps: [entry("cp_x", [], "A"), entry("CP_X", [], "a")],
			name: "Twice",
		});
		expect(twice.status).toBe(400);
		const badGroup = await send(admin, "POST", BASE, {
			maps: [entry("cp_x", [], 'say "hi"')],
			name: "Quotes",
		});
		expect(badGroup.status).toBe(400);
	});

	test("a map on hold cannot be added, and an old version comes back without it", async () => {
		const pool = await createPool("MvM", [
			entry("mvm_alps"),
			entry("mvm_test_held"),
		]);
		const held = { map: "mvm_test_held", reason: "it crashes the server" };
		HELD_MAPS.push(held);
		try {
			const message = "This map is on hold because it crashes the server";
			const add = await send(admin, "POST", BASE, {
				maps: [entry("mvm_test_held")],
				name: "Held",
			});
			expect(add.status).toBe(400);
			expect(await add.text()).toContain(message);
			const patch = (maps: unknown[]) =>
				send(admin, "PATCH", `${BASE}/${pool.id}`, { maps, revision: 1 });
			const edit = await patch(pool.maps);
			expect(edit.status).toBe(400);
			expect(await edit.text()).toContain(message);
			expect((await patch([entry("mvm_alps")])).status).toBe(200);

			const restored = await send(admin, "POST", `${BASE}/${pool.id}/restore`, {
				revision: 2,
				version: 1,
			});
			expect(restored.status).toBe(200);
			expect((await read(pool.id)).maps).toEqual([entry("mvm_alps")]);
		} finally {
			HELD_MAPS.splice(HELD_MAPS.indexOf(held), 1);
		}
	});

	test("create, read back, and the staff log row", async () => {
		const pool = await createPool("  MvM nights ", [
			entry("mvm_alps", [ALPS_OFF.toUpperCase(), "mvm_alps_not_a_mission"]),
			entry("cp_dustbowl"),
		]);
		expect(pool).toEqual({
			description: "",
			id: expect.any(String),
			mapCount: 2,
			// The popfile's own spelling; a mission that does not exist drops out.
			maps: [entry("mvm_alps", [ALPS_OFF]), entry("cp_dustbowl")],
			name: "MvM nights",
			revision: 1,
			serverIds: [],
			updatedAt: expect.any(String),
		});
		expect(await read(pool.id)).toEqual(pool);
		const { items } = (await (
			await send(mod, "GET", BASE)
		).json()) as MapPoolList;
		const { maps: _maps, ...summary } = pool;
		expect(items).toEqual([summary]);
		const [log] = await logMessages();
		expect(log).toContain("created map pool MvM nights with 2 map(s)");
		expect(log).toContain(STAFF_STEAM);
	});

	test("reorder, add, remove and switch missions: one save, one log row", async () => {
		const pool = await createPool("MvM", [
			entry("mvm_alps"),
			entry("cp_dustbowl"),
			entry("koth_x"),
		]);
		const res = await send(admin, "PATCH", `${BASE}/${pool.id}`, {
			maps: [entry("koth_x"), entry("mvm_alps", [ALPS_OFF]), entry("pl_y")],
			revision: 1,
		});
		expect(res.status).toBe(200);
		const saved = (await res.json()) as MapPool;
		expect(saved.revision).toBe(2);
		expect(saved.maps.map((m) => m.map)).toEqual([
			"koth_x",
			"mvm_alps",
			"pl_y",
		]);
		expect((await logMessages()).at(-1)).toContain(
			`edited map pool MvM (${pool.id}): added map pl_y; removed map cp_dustbowl; changed the order; changed the missions of mvm_alps`
		);

		// The same content again is not a new version, and no edit in the log.
		const same = await send(admin, "PATCH", `${BASE}/${pool.id}`, {
			maps: saved.maps,
			revision: 2,
		});
		expect(((await same.json()) as MapPool).revision).toBe(2);
		expect(await MapPoolVersionModel.countDocuments({})).toBe(2);
		expect(
			(await logMessages()).filter((m) => m.includes("edited map pool"))
		).toHaveLength(1);
	});

	test("an edit of an older revision is refused and changes nothing", async () => {
		const pool = await createPool("MvM");
		const first = await send(admin, "PATCH", `${BASE}/${pool.id}`, {
			name: "MvM A",
			revision: 1,
		});
		expect(first.status).toBe(200);
		const late = await send(admin, "PATCH", `${BASE}/${pool.id}`, {
			name: "MvM B",
			revision: 1,
		});
		expect(late.status).toBe(409);
		expect(await errorCode(late)).toBe("POOL_CHANGED");
		expect((await read(pool.id)).name).toBe("MvM A");
	});

	test("one pool per name, whatever the case", async () => {
		await createPool("MvM");
		const other = await createPool("Casual");
		const create = await send(admin, "POST", BASE, { name: "mvm" });
		expect(create.status).toBe(409);
		expect(await errorCode(create)).toBe("POOL_NAME_TAKEN");
		const rename = await send(admin, "PATCH", `${BASE}/${other.id}`, {
			name: "MVM",
			revision: 1,
		});
		expect(await errorCode(rename)).toBe("POOL_NAME_TAKEN");
		expect(await MapPoolModel.countDocuments({})).toBe(2);
	});

	test("bad input is a 400 and nothing is stored", async () => {
		const missions = missionsOf(
			(await (
				await send(mod, "GET", `${BASE}/catalog`)
			).json()) as MapPoolCatalog,
			"mvm_alps"
		);
		for (const body of [
			{ name: " " },
			{ name: "x".repeat(61) },
			{ maps: [entry("../cfg/server")], name: "A" },
			{ maps: [entry("mvm alps")], name: "A" },
			{ maps: [entry("mvm_alps", ["../../x"])], name: "A" },
			{ maps: [entry("mvm_alps"), entry("MVM_ALPS")], name: "A" },
			{
				maps: [
					entry(
						"mvm_alps",
						missions.map((m) => m.name)
					),
				],
				name: "A",
			},
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
			const res = await send(admin, "POST", BASE, body);
			expect({ body, status: res.status }).toEqual({ body, status: 400 });
		}
		expect(await MapPoolModel.countDocuments({})).toBe(0);
		expect(await logMessages()).toEqual([]);
	});

	test("the catalog has the map library and the missions", async () => {
		await NewMapModel.create([{ map: "pl_upward" }, { map: "cp_dustbowl" }]);
		const catalog = (await (
			await send(mod, "GET", `${BASE}/catalog`)
		).json()) as MapPoolCatalog;
		expect(catalog.library).toEqual(["cp_dustbowl", "pl_upward"]);
		expect(catalog.missions.mvm_alps).toContainEqual({
			label: "Siege Of The Week",
			name: ALPS_OFF,
			tier: "intermediate",
			waves: 4,
		});
	});
});

describe("servers", () => {
	test("a server has one pool; a pool in use cannot be deleted", async () => {
		const one = await addServer("203.0.113.7:27015");
		const two = await addServer("203.0.113.8:27015");
		const a = await createPool("A");
		const b = await createPool("B");
		const put = (id: string, serverIds: string[]) =>
			send(admin, "PUT", `${BASE}/${id}/servers`, { serverIds });

		expect((await put(a.id, [someId])).status).toBe(400);
		expect((await put(someId, [one])).status).toBe(404);
		const both = (await (await put(a.id, [one, two])).json()) as MapPool;
		expect(both.serverIds.toSorted()).toEqual([one, two].toSorted());
		expect((await logMessages()).at(-1)).toContain(
			"now played on 203.0.113.7:27015, 203.0.113.8:27015"
		);

		// Giving a server another pool takes it off the one it had.
		await put(b.id, [two]);
		expect((await read(a.id)).serverIds).toEqual([one]);
		const list = (await (await send(mod, "GET", BASE)).json()) as MapPoolList;
		expect(list.servers.map((s) => [s.address, s.poolId, s.readAt])).toEqual([
			["203.0.113.7:27015", a.id, null],
			["203.0.113.8:27015", b.id, null],
		]);

		const used = await send(admin, "DELETE", `${BASE}/${a.id}`);
		expect(used.status).toBe(409);
		expect(await errorCode(used)).toBe("POOL_IN_USE");
		await put(a.id, []);
		expect((await logMessages()).at(-1)).toContain(
			"no longer played on 203.0.113.7:27015"
		);
		expect((await send(admin, "DELETE", `${BASE}/${a.id}`)).status).toBe(200);
		expect(await MapPoolVersionModel.countDocuments({ poolId: a.id })).toBe(0);
		expect((await logMessages()).at(-1)).toContain("deleted map pool A");
		expect((await send(admin, "DELETE", `${BASE}/${a.id}`)).status).toBe(404);
	});

	test("a server that is gone does not keep its pool", async () => {
		const server = await addServer("203.0.113.7:27015");
		const pool = await createPool("A");
		const path = `${BASE}/${pool.id}`;
		await send(admin, "PUT", `${path}/servers`, { serverIds: [server] });
		expect((await send(admin, "DELETE", path)).status).toBe(409);
		await GameServerModel.deleteOne({ _id: server });
		expect((await send(admin, "DELETE", path)).status).toBe(200);
		expect(await MapPoolServerModel.countDocuments({})).toBe(0);
	});

	test("a save from an old page takes no server off the pool", async () => {
		const one = await addServer("203.0.113.7:27015");
		const two = await addServer("203.0.113.8:27015");
		const pool = await createPool("A");
		const put = (serverIds: string[], was: string[]) =>
			send(admin, "PUT", `${BASE}/${pool.id}/servers`, { serverIds, was });

		expect((await put([one], [])).status).toBe(200);
		// The second admin still has the page from before that.
		const late = await put([two], []);
		expect(late.status).toBe(409);
		expect(await errorCode(late)).toBe("POOL_CHANGED");
		expect((await read(pool.id)).serverIds).toEqual([one]);
		expect(await logMessages()).toHaveLength(2);

		expect((await put([one, two], [one])).status).toBe(200);
		// The order of the list does not count, nor does a server that is gone.
		await GameServerModel.deleteOne({ _id: one });
		expect((await put([two], [two])).status).toBe(200);
		expect((await read(pool.id)).serverIds).toEqual([two]);
	});
});

describe("versions", () => {
	test("go back to an older version, as a new one", async () => {
		const pool = await createPool("MvM", [entry("mvm_alps"), entry("cp_a")]);
		await send(admin, "PATCH", `${BASE}/${pool.id}`, {
			maps: [entry("cp_b")],
			revision: 1,
		});
		const restore = (revision: number, version: number) =>
			send(admin, "POST", `${BASE}/${pool.id}/restore`, { revision, version });
		expect(await errorCode(await restore(1, 1))).toBe("POOL_CHANGED");
		expect((await restore(2, 9)).status).toBe(404);

		const res = await restore(2, 1);
		expect(res.status).toBe(200);
		const back = (await res.json()) as MapPool;
		expect(back.revision).toBe(3);
		expect(back.maps).toEqual(pool.maps);
		expect((await logMessages()).at(-1)).toContain("went back to version 1:");

		const { items } = (await (
			await send(mod, "GET", `${BASE}/${pool.id}/versions`)
		).json()) as MapPoolVersionList;
		expect(items.map((v) => [v.revision, v.mapCount])).toEqual([
			[3, 2],
			[2, 1],
			[1, 2],
		]);
		expect(items[2]?.change).toBe("created the pool");
	});
});
