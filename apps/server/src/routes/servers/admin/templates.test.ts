// Server templates (titantf/titan#690): who may read and write them, what a
// save refuses, that nobody overwrites somebody else's save, servers moving
// between templates, versions, the staff log row of every change, what a game
// server on a template reads, and the templates a sponsor can pick. The rules:
// services/servers/templates.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type { MapPool } from "@hype/contracts/staff-map-pools";
import type { ServerConfig } from "@hype/contracts/staff-server-configs";
import type {
	ServerTemplate,
	ServerTemplateList,
	ServerTemplateVersionList,
	SponsorTemplateList,
} from "@hype/contracts/staff-server-templates";

import {
	buildApp,
	connect,
	db,
	disconnect,
	errorCode,
	freshData,
	logMessages,
	PLAYER_ID,
	PLAYER_STEAM,
	send,
} from "./maps-commands.testing";

const { GameServerModel, ServerTemplateModel, SponsoredServerModel } = db;
const { recordPluginReport, wantedPlugins } = await import(
	"../../../services/servers/plugins"
);
const { poolForServer } = await import(
	"../../../services/servers/map-pools/game-read"
);
const { configsForServer } = await import(
	"../../../services/servers/templates/game-read"
);
const { listSponsorTemplates, pickSponsorTemplate } = await import(
	"../../../services/servers/templates/sponsor"
);

const admin = buildApp("admin");
const mod = buildApp("mod");
const BASE = "/admin/templates";
const someId = String(new db.mongoose.Types.ObjectId());

beforeAll(connect, 60_000);
beforeEach(freshData);
afterAll(disconnect);

const plugin = (name: string, on: boolean) => ({ name, on });
const setting = (name: string, value: string) => ({ name, value });
const objectId = (id: string) => new db.mongoose.Types.ObjectId(id);

async function createTemplate(name: string, body: object = {}) {
	const res = await send(admin, "POST", BASE, { name, ...body });
	expect(res.status).toBe(201);
	return (await res.json()) as ServerTemplate;
}

const read = async (id: string) =>
	(await (await send(mod, "GET", `${BASE}/${id}`)).json()) as ServerTemplate;

const list = async () =>
	(await (await send(mod, "GET", BASE)).json()) as ServerTemplateList;

const addServer = async (address: string) =>
	String((await GameServerModel.create({ address, region: "SEA" }))._id);

const putServers = (id: string, serverIds: string[]) =>
	send(admin, "PUT", `${BASE}/${id}/servers`, { serverIds });

async function createPool() {
	const res = await send(admin, "POST", "/admin/map-pools", {
		maps: [{ group: "", map: "mvm_alps", offMissions: [] }],
		name: "MvM",
	});
	expect(res.status).toBe(201);
	return (await res.json()) as MapPool;
}

async function createPack() {
	const res = await send(admin, "POST", "/admin/configs/packs", {
		matches: ["vsh_*"],
		name: "VSH",
		plugins: [plugin("disabled/vsh", true)],
		settings: [setting("sv_gravity", "600")],
	});
	expect(res.status).toBe(201);
	return ((await res.json()) as ServerConfig).key.replace("pack-", "");
}

describe("roles", () => {
	const WRITES: [string, string, unknown?][] = [
		["POST", BASE, { name: "MvM" }],
		["PATCH", `${BASE}/${someId}`, { name: "MvM", revision: 1 }],
		["DELETE", `${BASE}/${someId}`],
		["PUT", `${BASE}/${someId}/servers`, { serverIds: [] }],
		["PUT", `${BASE}/${someId}/sponsors`, { sponsorPick: true }],
		["POST", `${BASE}/${someId}/restore`, { revision: 2, version: 1 }],
	];
	const READS = [BASE, `${BASE}/${someId}`, `${BASE}/${someId}/versions`];

	for (const role of ["user", "mod"]) {
		test(`${role} cannot change a template`, async () => {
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
			expect(await ServerTemplateModel.countDocuments({})).toBe(0);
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

describe("saves", () => {
	test("create, edit, and refuse what would break a server", async () => {
		const pool = await createPool();
		const packId = await createPack();
		const made = await createTemplate("MvM", {
			description: "Mann vs Machine",
			packIds: [packId],
			plugins: [plugin("funcommands", false), plugin("rtd.smx", true)],
			poolId: pool.id,
			settings: [setting("mp_timelimit", "30")],
		});
		expect(made).toMatchObject({
			description: "Mann vs Machine",
			packIds: [packId],
			pluginCount: 2,
			plugins: [plugin("funcommands", false), plugin("rtd", true)],
			poolId: pool.id,
			revision: 1,
			serverIds: [],
			settingCount: 1,
			sponsorPick: false,
		});
		expect(await read(made.id)).toEqual(made);
		expect((await logMessages()).at(-1)).toContain(
			"created server template MvM"
		);

		const taken = await send(admin, "POST", BASE, { name: "mvm" });
		expect(await errorCode(taken)).toBe("TEMPLATE_NAME_TAKEN");
		const refused = [
			{ name: "A", settings: [setting("rcon_password", "x")] },
			{ name: "B", plugins: [plugin("../escape", true)] },
			{ name: "C", poolId: someId },
			{ name: "D", packIds: [someId] },
		];
		for (const body of refused) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
			const res = await send(admin, "POST", BASE, body);
			expect({ body, status: res.status }).toEqual({ body, status: 400 });
		}
		expect(await ServerTemplateModel.countDocuments({})).toBe(1);

		const edit = (revision: number, body: object) =>
			send(admin, "PATCH", `${BASE}/${made.id}`, { revision, ...body });
		const saved = (await (
			await edit(1, { settings: [setting("mp_timelimit", "20")] })
		).json()) as ServerTemplate;
		expect(saved.revision).toBe(2);
		expect((await logMessages()).at(-1)).toContain(
			"edited server template MvM"
		);
		const stale = await edit(1, { name: "Other" });
		expect(stale.status).toBe(409);
		expect(await errorCode(stale)).toBe("TEMPLATE_CHANGED");
		expect((await read(made.id)).name).toBe("MvM");

		// A pool or game mode a template uses cannot be deleted.
		const poolGone = await send(admin, "DELETE", `/admin/map-pools/${pool.id}`);
		expect(await errorCode(poolGone)).toBe("POOL_IN_USE");
		const packGone = await send(
			admin,
			"DELETE",
			`/admin/configs/pack-${packId}`
		);
		expect(await errorCode(packGone)).toBe("PACK_IN_USE");
	});

	test("go back to an older version, as a new one", async () => {
		const made = await createTemplate("MvM", {
			plugins: [plugin("funcommands", false)],
		});
		await send(admin, "PATCH", `${BASE}/${made.id}`, {
			plugins: [],
			revision: 1,
		});
		const restore = (revision: number, version: number) =>
			send(admin, "POST", `${BASE}/${made.id}/restore`, { revision, version });
		expect(await errorCode(await restore(1, 1))).toBe("TEMPLATE_CHANGED");
		expect((await restore(2, 9)).status).toBe(404);

		const back = (await (await restore(2, 1)).json()) as ServerTemplate;
		expect(back.revision).toBe(3);
		expect(back.plugins).toEqual([plugin("funcommands", false)]);
		expect((await logMessages()).at(-1)).toContain("went back to version 1:");

		const { items } = (await (
			await send(mod, "GET", `${BASE}/${made.id}/versions`)
		).json()) as ServerTemplateVersionList;
		expect(items.map((v) => v.revision)).toEqual([3, 2, 1]);
		expect(items[2]?.change).toBe("created the template");
	});
});

describe("servers", () => {
	test("a server is on one template; a template in use stays", async () => {
		const one = await addServer("203.0.113.7:27015");
		const two = await addServer("203.0.113.8:27015");
		const a = await createTemplate("A");
		const b = await createTemplate("B");

		expect((await putServers(a.id, [someId])).status).toBe(400);
		expect((await putServers(someId, [one])).status).toBe(404);
		const both = (await (
			await putServers(a.id, [one, two])
		).json()) as ServerTemplate;
		expect(both.serverIds.toSorted()).toEqual([one, two].toSorted());

		// Putting a server on another template takes it off the one it had.
		await putServers(b.id, [two]);
		expect((await logMessages()).at(-1)).toContain("moved off A");
		expect((await read(a.id)).serverIds).toEqual([one]);
		const { servers } = await list();
		expect(servers.map((s) => [s.id, s.templateId])).toEqual([
			[one, a.id],
			[two, b.id],
		]);

		const used = await send(admin, "DELETE", `${BASE}/${a.id}`);
		expect(await errorCode(used)).toBe("TEMPLATE_IN_USE");
		await putServers(a.id, []);
		expect((await send(admin, "DELETE", `${BASE}/${a.id}`)).status).toBe(200);
		expect((await logMessages()).at(-1)).toContain("deleted server template A");
		expect((await send(admin, "GET", `${BASE}/${a.id}`)).status).toBe(404);
	});

	test("a save from an old page takes no server off the template", async () => {
		const one = await addServer("203.0.113.7:27015");
		const two = await addServer("203.0.113.8:27015");
		const { id } = await createTemplate("A");
		const put = (serverIds: string[], was: string[]) =>
			send(admin, "PUT", `${BASE}/${id}/servers`, { serverIds, was });

		expect((await put([one], [])).status).toBe(200);
		const late = await put([two], []);
		expect(late.status).toBe(409);
		expect(await errorCode(late)).toBe("TEMPLATE_CHANGED");
		expect((await read(id)).serverIds).toEqual([one]);
		expect((await put([one, two], [one])).status).toBe(200);
		expect((await put([two], [two, one])).status).toBe(200);
	});
});

describe("game reads", () => {
	test("a server reads the pool, plugins and settings", async () => {
		const serverId = await addServer("203.0.113.7:27015");
		const server = objectId(serverId);
		expect(await configsForServer(server, "vsh_castle")).toEqual({
			plugins: [],
			settings: [],
			template: null,
		});

		const pool = await createPool();
		const packId = await createPack();
		const made = await createTemplate("MvM", {
			packIds: [packId],
			plugins: [
				plugin("funcommands", false),
				plugin("disabled/map-only", false),
				plugin("titan-api", false),
				plugin("rtd", true),
			],
			poolId: pool.id,
			settings: [setting("mp_timelimit", "30")],
		});
		await putServers(made.id, [serverId]);
		const ref = { id: made.id, name: "MvM", revision: 1 };

		const read1 = await poolForServer(server);
		expect(read1.template).toEqual(ref);
		expect(read1.pool?.id).toBe(pool.id);

		const wanted = await wantedPlugins(server);
		expect(wanted.off).toEqual(["funcommands.smx"]);
		expect(wanted.template).toEqual(ref);

		const current = await configsForServer(server, "vsh_castle");
		expect(current.template).toEqual(ref);
		expect(current.plugins).toEqual([plugin("disabled/vsh", true)]);
		expect(current.settings).toContainEqual(setting("mp_timelimit", "30"));
		expect(current.settings).toContainEqual(setting("sv_gravity", "600"));
		const other = await configsForServer(server, "mvm_alps");
		expect(other.plugins).toEqual([]);
		expect(other.settings).toEqual([setting("mp_timelimit", "30")]);

		// An edit: the off list changes, and so does its revision.
		await send(admin, "PATCH", `${BASE}/${made.id}`, {
			plugins: [plugin("funcommands", true)],
			revision: 1,
		});
		const after = await wantedPlugins(server);
		expect(after.off).toEqual([]);
		expect(after.revision).not.toBe(wanted.revision);
		expect(after.template?.revision).toBe(2);

		// The server says what it applied; staff see it on the list.
		await recordPluginReport(server, [], { id: made.id, revision: 2 });
		const { servers } = await list();
		expect(servers[0]).toMatchObject({
			reportedTemplateId: made.id,
			reportedTemplateRevision: 2,
			templateId: made.id,
		});
	});
});

describe("all servers, templates and exceptions", () => {
	test("a later level decides which plugins are off", async () => {
		const serverId = await addServer("203.0.113.7:27015");
		const server = objectId(serverId);
		const made = await createTemplate("MvM", {
			plugins: [plugin("funcommands", false), plugin("nextmap", false)],
		});
		await putServers(made.id, [serverId]);
		const before = await wantedPlugins(server);

		const save = (key: string, plugins: object[]) =>
			send(admin, "PATCH", `/admin/configs/${key}`, { plugins, revision: 0 });
		expect((await save("all", [plugin("rtd", false)])).status).toBe(200);
		const withAll = await wantedPlugins(server);
		expect(withAll.off).toEqual(["rtd.smx", "funcommands.smx", "nextmap.smx"]);
		// The revision moves with the list, so the server reads it again.
		expect(withAll.revision).toBeGreaterThan(before.revision);

		const exceptions = await save(`server-${serverId}`, [
			plugin("funcommands", true),
		]);
		expect(exceptions.status).toBe(200);
		const own = await wantedPlugins(server);
		expect(own.off).toEqual(["rtd.smx", "nextmap.smx"]);
		expect(own.revision).toBeGreaterThan(withAll.revision);
	});
});

describe("sponsors", () => {
	const setSponsors = (id: string, sponsorPick: boolean) =>
		send(admin, "PUT", `${BASE}/${id}/sponsors`, { sponsorPick });
	const player = String(PLAYER_ID);
	const logged: string[] = [];
	const pick = (serverId: string, templateId: string, userId = player) =>
		pickSponsorTemplate(userId, serverId, templateId, (text) => {
			logged.push(text);
			return Promise.resolve();
		});
	const sponsor = (serverId: string) =>
		SponsoredServerModel.create({
			gameServerId: objectId(serverId),
			source: "adopted",
			steamId: PLAYER_STEAM,
			userId: PLAYER_ID,
		});

	beforeEach(() => {
		logged.length = 0;
	});

	test("the switch is logged, and changes nothing the servers read", async () => {
		const made = await createTemplate("MvM");
		const res = await setSponsors(made.id, true);
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({ revision: 1, sponsorPick: true });
		expect((await read(made.id)).sponsorPick).toBe(true);
		expect((await logMessages()).at(-1)).toContain("sponsors can pick it");
		expect((await setSponsors(someId, true)).status).toBe(404);
	});

	test("only marked templates are offered, by name and map pool", async () => {
		const pool = await createPool();
		const marked = await createTemplate("MvM", {
			description: "Mann vs Machine",
			poolId: pool.id,
		});
		await createTemplate("Staff only");
		expect((await listSponsorTemplates()).items).toEqual([]);
		await setSponsors(marked.id, true);
		const expected: SponsorTemplateList = {
			items: [
				{
					description: "Mann vs Machine",
					id: marked.id,
					mapPool: pool.name,
					name: "MvM",
				},
			],
		};
		expect(await listSponsorTemplates()).toEqual(expected);
	});

	test("a sponsor puts their own server on a marked template", async () => {
		const serverId = await addServer("203.0.113.7:27015");
		await sponsor(serverId);
		const old = await createTemplate("Old");
		await putServers(old.id, [serverId]);
		const offered = await createTemplate("MvM");
		await setSponsors(offered.id, true);
		const before = await wantedPlugins(objectId(serverId));

		expect(await pick(serverId, offered.id)).toEqual({
			serverId,
			templateId: offered.id,
		});
		expect((await read(old.id)).serverIds).toEqual([]);
		expect((await read(offered.id)).serverIds).toEqual([serverId]);
		expect((await wantedPlugins(objectId(serverId))).revision).toBeGreaterThan(
			before.revision
		);
		expect(logged).toHaveLength(1);
		// The same choice again changes nothing.
		await pick(serverId, offered.id);
		expect(logged).toHaveLength(1);
	});

	test("anything else is refused, and the server stays where it is", async () => {
		const mine = await addServer("203.0.113.7:27015");
		const other = await addServer("203.0.113.8:27015");
		await sponsor(mine);
		const hidden = await createTemplate("Staff only");
		const offered = await createTemplate("MvM");
		await setSponsors(offered.id, true);

		await expect(pick(mine, hidden.id)).rejects.toMatchObject({
			code: "TEMPLATE_NOT_OFFERED",
		});
		await expect(pick(mine, someId)).rejects.toMatchObject({
			code: "TEMPLATE_NOT_OFFERED",
		});
		// Not their server, no server at all, and not the sponsor.
		await expect(pick(other, offered.id)).rejects.toMatchObject({
			status: 404,
		});
		await expect(pick(someId, offered.id)).rejects.toMatchObject({
			status: 404,
		});
		await expect(pick(mine, offered.id, someId)).rejects.toMatchObject({
			status: 404,
		});
		// The mark taken off again.
		await setSponsors(offered.id, false);
		await expect(pick(mine, offered.id)).rejects.toMatchObject({
			code: "TEMPLATE_NOT_OFFERED",
		});
		expect((await read(offered.id)).serverIds).toEqual([]);
		expect(logged).toEqual([]);
	});
});
