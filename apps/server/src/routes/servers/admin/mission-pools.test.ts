// Mission pools: who may read and write them, what a save refuses, where a
// pool plays, what a server plays in the end, versions, one mission added by
// the approve step, and the staff log row of every change.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type {
	MissionPool,
	MissionPoolPlaces,
	MissionPoolPlacesBody,
	MissionPoolSummary,
	MissionPoolVersion,
	MissionTargetRow,
	NewServerMission,
	ServerMission,
	ServerMissionList,
} from "@hype/contracts/staff-mission-pools";
import { withTransaction } from "@hype/db/lib/tx";

import {
	buildApp,
	connect,
	db,
	disconnect,
	errorCode,
	freshData,
	logMessages,
	PLAYER_ID,
	STAFF_STEAM,
	send,
} from "./maps-commands.testing";

const { addMissionToPools } = await import(
	"../../../services/servers/mission-pools/add"
);
const {
	GameServerModel,
	MapPoolModel,
	MapPoolServerModel,
	MissionPoolModel,
	MissionPoolVersionModel,
	ServerMissionModel,
	ServerTemplateModel,
} = db;
const admin = buildApp("admin");
const mod = buildApp("mod");
const BASE = "/admin/mission-pools";
const MAP = "mvm_alps";
const SIEGE = "mvm_alps_int_siege_of_the_week";
const SOLO = "mvm_alps_int_solo_one_mann_army";
const MADE = "mvm_alps_adv_made_by_player";
const someId = String(new db.mongoose.Types.ObjectId());

beforeAll(connect, 60_000);
beforeEach(freshData);
afterAll(disconnect);

const entry = (mission: string, on = true, weight = 1, map = MAP) => ({
	map,
	mission,
	on,
	weight,
});
const places = (over: Partial<MissionPoolPlaces> = {}): MissionPoolPlaces => ({
	forAll: false,
	serverIds: [],
	templateIds: [],
	...over,
});

async function createPool(name: string, entries = [entry(SIEGE)]) {
	const res = await send(admin, "POST", BASE, { entries, name });
	expect(res.status).toBe(201);
	return (await res.json()) as MissionPool;
}

async function read<T>(path: string): Promise<T> {
	const res = await send(mod, "GET", path);
	expect({ path, status: res.status }).toEqual({ path, status: 200 });
	return (await res.json()) as T;
}

const place = (id: string, over: Partial<MissionPoolPlacesBody>) =>
	send(admin, "PUT", `${BASE}/${id}/targets`, { ...places(), ...over });

const addServer = async (address: string) =>
	String((await GameServerModel.create({ address, region: "SEA" }))._id);

const addTemplate = async (name: string, serverIds: string[]) =>
	String((await ServerTemplateModel.create({ name, serverIds }))._id);

const finalOf = (serverId: string) =>
	read<ServerMissionList>(`${BASE}/final?serverId=${serverId}`);

const alps = (list: ServerMissionList) =>
	Object.fromEntries(
		list.missions
			.filter((m) => m.map === MAP)
			.map((m) => [m.name, [m.origin, m.on, m.weight]])
	);

describe("roles", () => {
	const WRITES: [string, string, unknown?][] = [
		["POST", BASE, { name: "MvM" }],
		["PATCH", `${BASE}/${someId}`, { name: "MvM", revision: 1 }],
		["DELETE", `${BASE}/${someId}`],
		["PUT", `${BASE}/${someId}/targets`, places()],
		["POST", `${BASE}/${someId}/restore`, { revision: 2, version: 1 }],
		["POST", `${BASE}/check`, { ...places(), entries: [] }],
	];
	const READS = [
		"/admin/missions",
		BASE,
		`${BASE}/targets`,
		`${BASE}/final?serverId=${someId}`,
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
			expect(await MissionPoolModel.countDocuments({})).toBe(0);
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
	test("the list has titan's missions, TF2's own and the old servers'", async () => {
		const { items } = await read<{ items: ServerMission[] }>("/admin/missions");
		const sources = new Set(items.map((mission) => mission.source));
		expect(sources).toEqual(new Set(["archive", "repo", "stock"]));
		expect(new Set(items.map((m) => m.name.toLowerCase())).size).toBe(
			items.length
		);
	});

	test("create, read back, and the staff log row", async () => {
		const pool = await createPool("  Alps nights ", [
			entry(SIEGE.toUpperCase(), false, 3),
		]);
		expect(pool).toEqual({
			description: "",
			// The mission's own spelling.
			entries: [entry(SIEGE, false, 3)],
			entryCount: 1,
			forAll: false,
			id: expect.any(String),
			name: "Alps nights",
			onCount: 0,
			revision: 1,
			serverIds: [],
			templateIds: [],
			updatedAt: expect.any(String),
		});
		expect(await read<MissionPool>(`${BASE}/${pool.id}`)).toEqual(pool);
		const { entries: _entries, ...summary } = pool;
		const { items } = await read<{ items: MissionPoolSummary[] }>(BASE);
		expect(items).toEqual([summary]);
		const [log] = await logMessages();
		expect(log).toContain("created mission pool Alps nights with 1 mission(s)");
		expect(log).toContain(STAFF_STEAM);
	});

	test("one save is one version and one log row; an old revision is refused", async () => {
		const pool = await createPool("A");
		const patch = (body: object) =>
			send(admin, "PATCH", `${BASE}/${pool.id}`, body);
		const saved = await patch({ entries: [entry(SIEGE, false)], revision: 1 });
		expect(((await saved.json()) as MissionPool).revision).toBe(2);
		expect((await logMessages()).at(-1)).toContain(`switched off ${SIEGE}`);

		// The same content again is no new version.
		const same = await patch({ entries: [entry(SIEGE, false)], revision: 2 });
		expect(((await same.json()) as MissionPool).revision).toBe(2);
		expect(await MissionPoolVersionModel.countDocuments({})).toBe(2);

		const late = await patch({ name: "B", revision: 1 });
		expect(late.status).toBe(409);
		expect(await errorCode(late)).toBe("MISSION_POOL_CHANGED");
	});

	test("bad input stores nothing", async () => {
		await createPool("Taken");
		const stored = await logMessages();
		for (const [body, status] of [
			[{ name: " " }, 400],
			[{ name: "taken" }, 409],
			[{ entries: [entry("mvm_alps_not_a_mission")], name: "A" }, 400],
			[{ entries: [entry(SIEGE), entry(SIEGE)], name: "A" }, 400],
			[{ entries: [entry(SIEGE, true, 11)], name: "A" }, 400],
			[{ entries: [entry("../cfg/server")], name: "A" }, 400],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
			const res = await send(admin, "POST", BASE, body);
			expect({ body, status: res.status }).toEqual({ body, status });
		}
		expect(await MissionPoolModel.countDocuments({})).toBe(1);
		expect(await logMessages()).toEqual(stored);
	});
});

describe("where a pool plays", () => {
	test("a place has one pool; one that plays cannot be deleted", async () => {
		const server = await addServer("203.0.113.7:27015");
		const template = await addTemplate("MvM", [server]);
		const a = await createPool("A");
		const b = await createPool("B");
		expect((await place(a.id, { serverIds: [someId] })).status).toBe(400);
		expect((await place(a.id, { templateIds: [someId] })).status).toBe(400);
		expect((await place(someId, { forAll: true })).status).toBe(404);

		const all = { forAll: true, serverIds: [server], templateIds: [template] };
		const put = await place(a.id, all);
		expect(await put.json()).toMatchObject({ ...all, revision: 1 });
		const used = await send(admin, "DELETE", `${BASE}/${a.id}`);
		expect(await errorCode(used)).toBe("MISSION_POOL_IN_USE");

		// Naming a place for another pool takes it off the one it had.
		expect((await place(b.id, all)).status).toBe(200);
		expect((await logMessages()).at(-1)).toContain("template MvM had A");
		const { items } = await read<{ items: MissionTargetRow[] }>(
			`${BASE}/targets`
		);
		expect(items.map((t) => [t.target.scope, t.poolName, t.serverIds])).toEqual(
			[
				["global", "B", [server]],
				["template", "B", [server]],
				["server", "B", [server]],
			]
		);
		expect((await send(admin, "DELETE", `${BASE}/${a.id}`)).status).toBe(200);
		expect(await MissionPoolVersionModel.countDocuments({ poolId: a.id })).toBe(
			0
		);
	});

	test("a server or template that is gone never blocks a pool", async () => {
		const gone = await addServer("203.0.113.7:27015");
		const kept = await addServer("203.0.113.8:27015");
		const template = await addTemplate("MvM", []);
		const pool = await createPool("A");
		const seen = { serverIds: [gone, kept], templateIds: [template] };
		expect((await place(pool.id, seen)).status).toBe(200);
		// As older deletes left them: the pool still names both.
		await GameServerModel.deleteOne({ _id: gone });
		await ServerTemplateModel.deleteOne({ _id: template });

		const unknown = await place(pool.id, { serverIds: [kept, someId] });
		expect(unknown.status).toBe(400);
		const same = await place(pool.id, { ...seen, was: places(seen) });
		expect(same.status).toBe(200);
		const now = await MissionPoolModel.findById(pool.id).lean();
		expect(now?.serverIds.map(String)).toEqual([kept]);
		expect(now?.templateIds).toEqual([]);

		await GameServerModel.deleteOne({ _id: kept });
		const removed = await send(admin, "DELETE", `${BASE}/${pool.id}`);
		expect(removed.status).toBe(200);
	});

	test("a deleted template is taken off its pool", async () => {
		const server = await addServer("203.0.113.7:27015");
		const template = await addTemplate("MvM", [server]);
		const pool = await createPool("A");
		await place(pool.id, { templateIds: [template] });
		const remove = () => send(admin, "DELETE", `/admin/templates/${template}`);
		expect((await remove()).status).toBe(409);
		// Its only server left the registry before that took it off the template.
		await GameServerModel.deleteOne({ _id: server });
		expect((await remove()).status).toBe(200);
		const now = await MissionPoolModel.findById(pool.id).lean();
		expect(now?.templateIds).toEqual([]);
	});

	test("a save from an old page takes nothing off the pool", async () => {
		const [first, second, third] = [
			await addTemplate("One", []),
			await addTemplate("Two", []),
			await addTemplate("Three", []),
		];
		const pool = await createPool("A");
		await place(pool.id, { templateIds: [first] });
		const was = places({ templateIds: [first] });
		// Somebody else adds the second one, after this page was opened.
		await place(pool.id, { templateIds: [first, second], was });
		const late = await place(pool.id, { templateIds: [first, third], was });
		expect(late.status).toBe(409);
		expect(await errorCode(late)).toBe("MISSION_POOL_CHANGED");
		const now = await read<MissionPool>(`${BASE}/${pool.id}`);
		expect(now.templateIds).toEqual([first, second]);

		const all = [third, second, first];
		const again = await place(pool.id, {
			templateIds: all,
			was: places({ templateIds: [second, first] }),
		});
		expect(await again.json()).toMatchObject({ templateIds: all });
	});

	test("the pool for all, then the template's, then the server's own", async () => {
		const server = await addServer("203.0.113.7:27015");
		const other = await addServer("203.0.113.8:27015");
		const template = await addTemplate("MvM", [server]);
		const installed = alps(await finalOf(server));
		expect(Object.keys(installed).length).toBeGreaterThan(1);
		expect(installed[SIEGE]).toEqual(["installed", true, 1]);

		const all = await createPool("All", [entry(SIEGE), entry(SOLO)]);
		const mvm = await createPool("MvM", [entry(SIEGE, true, 5)]);
		const own = await createPool("Own", [entry(SIEGE, false)]);
		await place(all.id, { forAll: true });
		await place(mvm.id, { templateIds: [template] });
		expect(alps(await finalOf(server))).toEqual({
			[SOLO]: ["global", true, 1],
			[SIEGE]: ["template", true, 5],
		});
		expect(alps(await finalOf(other))[SIEGE]).toEqual(["global", true, 1]);
		await place(own.id, { serverIds: [server] });
		expect(alps(await finalOf(server))[SIEGE]).toEqual(["server", false, 1]);
	});

	test("tells of maps with nothing on, and of maps the server lacks", async () => {
		const server = await addServer("203.0.113.7:27015");
		const { _id: poolId } = await MapPoolModel.create({
			maps: [{ map: "mvm_decoy" }],
			name: "Decoy only",
		});
		await MapPoolServerModel.create({ poolId, serverId: server });
		const pool = await createPool("A");
		await place(pool.id, { serverIds: [server] });
		const list = await finalOf(server);
		expect(list.maps).toEqual(["mvm_decoy"]);
		expect(list.nothingOn).toEqual([]);
		expect(list.warnings).toEqual([
			{ kind: "map", map: MAP, text: expect.stringContaining(SIEGE) },
		]);

		await place(pool.id, { forAll: true });
		await send(admin, "PATCH", `${BASE}/${pool.id}`, {
			entries: [entry(SIEGE, false)],
			revision: 1,
		});
		expect((await finalOf(server)).nothingOn).toEqual([MAP]);
	});
});

test("go back to an older version, as a new one", async () => {
	const pool = await createPool("A", [entry(SIEGE), entry(SOLO)]);
	await send(admin, "PATCH", `${BASE}/${pool.id}`, {
		entries: [entry(SOLO)],
		revision: 1,
	});
	const restore = (revision: number, version: number) =>
		send(admin, "POST", `${BASE}/${pool.id}/restore`, { revision, version });
	expect(await errorCode(await restore(1, 1))).toBe("MISSION_POOL_CHANGED");
	expect((await restore(2, 9)).status).toBe(404);
	const back = (await (await restore(2, 1)).json()) as MissionPool;
	expect([back.revision, back.entries]).toEqual([3, pool.entries]);
	expect((await logMessages()).at(-1)).toContain("went back to version 1:");
	const { items } = await read<{ items: MissionPoolVersion[] }>(
		`${BASE}/${pool.id}/versions`
	);
	expect(items.map((v) => [v.revision, v.entryCount])).toEqual([
		[3, 2],
		[2, 1],
		[1, 2],
	]);
});

describe("one mission into pools", () => {
	const mission: NewServerMission = {
		label: "Made By Player",
		makerId: String(PLAYER_ID),
		map: MAP,
		name: MADE,
		needsRafmod: false,
		popfile: "WaveSchedule\n{\n}\n",
		source: "maker",
		submissionId: null,
		tier: "advanced",
		waves: 1,
	};
	const lines: string[] = [];
	const add = (input: Partial<Parameters<typeof addMissionToPools>[0]> = {}) =>
		withTransaction((session) =>
			addMissionToPools(
				{
					log: (line) => Promise.resolve(lines.push(line)),
					mission,
					targets: [{ scope: "global" }],
					...input,
				},
				session
			)
		);

	test("plays next to the others, on the servers it was approved for", async () => {
		const server = await addServer("203.0.113.7:27015");
		const other = await addServer("203.0.113.8:27015");
		const target = { scope: "server", serverId: server } as const;
		const before = Object.keys(alps(await finalOf(server))).length;
		expect(await add({ targets: [target, target] })).toEqual({
			added: [target],
			alreadyThere: [],
			newFile: true,
			serverIds: [server],
		});
		const list = alps(await finalOf(server));
		expect(list[MADE]).toEqual(["server", true, 1]);
		expect(Object.keys(list)).toHaveLength(before + 1);
		expect(alps(await finalOf(other))[MADE]).toBeUndefined();

		expect((await add({ targets: [target] })).alreadyThere).toEqual([target]);
		expect(await ServerMissionModel.countDocuments({})).toBe(1);

		// A first pool for all starts with every installed mission.
		await add();
		const all = await MissionPoolModel.findOne({ forAll: true }).lean();
		expect(all?.entries.length).toBeGreaterThan(before);
		expect(alps(await finalOf(other))[MADE]).toEqual(["global", true, 1]);
	});

	test("a taken name or a refused server saves nothing", async () => {
		await addServer("203.0.113.7:27015");
		await expect(
			add({ mission: { ...mission, name: SIEGE } })
		).rejects.toMatchObject({ code: "MISSION_NAME_TAKEN" });
		await expect(
			add({ mayChange: () => Promise.reject(new Error("not yours")) })
		).rejects.toThrow("not yours");
		await expect(
			add({ mission: { ...mission, popfile: "caf\u00e9" } })
		).rejects.toThrow("ASCII");
		expect(await ServerMissionModel.countDocuments({})).toBe(0);
		expect(await MissionPoolModel.countDocuments({})).toBe(0);
	});
});
