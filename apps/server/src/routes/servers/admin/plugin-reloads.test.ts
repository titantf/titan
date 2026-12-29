// Reload on running servers (titantf/titan#1076): the commands reach the
// online servers in order, an offline one gets nothing, the answers come back
// per server, and nobody reaches a server outside their grant.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type {
	ServerReloadSent,
	ServerReloadStatus,
} from "@hype/contracts/staff-server-reload";

import {
	buildApp,
	connect,
	db,
	disconnect,
	errorCode,
	freshData,
	logMessages,
	STAFF_ID,
	STAFF_STEAM,
	send,
} from "./maps-commands.testing";

const { seedLive } = await import(
	"../../../services/servers/live-state/testing"
);
const { ackRconCommand, claimRconCommands } = await import(
	"../../../services/servers/game"
);
const { GameServerModel, RconCommandModel, RoleGrantModel, mongoose } = db;

const admin = buildApp("admin");
const BASE = "/admin/plugin-reloads";

let online = "";
let offline = "";

async function server(alias: string, serial: number): Promise<string> {
	const doc = await GameServerModel.create({
		address: `10.8.2.${serial}:27015`,
		alias,
		region: "HK",
	});
	return String(doc._id);
}

const idOf = (id: string) => new mongoose.Types.ObjectId(id);
const status = async (ids: readonly string[]) =>
	(await (
		await send(admin, "GET", `${BASE}?ids=${ids.join(",")}`)
	).json()) as ServerReloadStatus;

beforeAll(connect, 60_000);
beforeEach(async () => {
	await freshData();
	online = await server("titan.tf HK 1", 1);
	offline = await server("titan.tf HK 2", 2);
	await seedLive(idOf(online), { hostname: "HK 1", map: "tfdb_box" });
});
afterAll(disconnect);

describe("a reload", () => {
	test("goes to the online servers in order, and says who got nothing", async () => {
		const res = await send(admin, "POST", BASE, {
			cfg: "sourcemod/rocket.cfg",
			phrases: true,
			plugin: "rocket.smx",
			serverIds: [offline, online],
		});
		expect(res.status).toBe(201);
		const sent = (await res.json()) as ServerReloadSent;
		const commands = [
			"sm_reload_translations",
			"sm plugins reload rocket",
			"sm_execcfg sourcemod/rocket.cfg",
		];
		expect(sent.commands).toEqual(commands);
		expect(
			sent.servers.map((s) => [s.name, s.id, s.commandIds.length])
		).toEqual([
			["titan.tf HK 1", online, 3],
			["titan.tf HK 2", offline, 0],
		]);
		expect(await RconCommandModel.countDocuments({ serverId: offline })).toBe(
			0
		);
		const claimed = await claimRconCommands(idOf(online));
		expect(claimed.map(({ command }) => command)).toEqual(commands);
		expect(claimed.map(({ id }) => id)).toEqual(
			sent.servers[0]?.commandIds ?? []
		);
		const log = (await logMessages()).at(-1);
		expect(log).toContain(`reloaded on titan.tf HK 1: ${commands.join("; ")}`);
		expect(log).not.toContain("HK 2");
	});

	test("the server's own answer is the result", async () => {
		const res = await send(admin, "POST", BASE, {
			plugin: "rocket",
			serverIds: [online],
		});
		const sent = (await res.json()) as ServerReloadSent;
		const ids = sent.servers[0]?.commandIds ?? [];
		const [id = ""] = ids;
		expect((await status(ids)).items).toEqual([
			{ answer: null, id, taken: false },
		]);
		await claimRconCommands(idOf(online));
		expect((await status(ids)).items).toEqual([
			{ answer: null, id, taken: true },
		]);
		const answer = "[SM] Plugin rocket.smx reloaded successfully.";
		await ackRconCommand(idOf(online), id, answer);
		expect((await status(ids)).items).toEqual([{ answer, id, taken: true }]);
	});

	test("you see only what you sent yourself", async () => {
		const other = await RconCommandModel.create({
			command: "status",
			issuerUserId: new mongoose.Types.ObjectId(),
			serverId: online,
		});
		const own = await RconCommandModel.create({
			command: "status",
			issuerUserId: STAFF_ID,
			serverId: online,
		});
		const { items } = await status([String(other._id), String(own._id)]);
		expect(items.map(({ id }) => id)).toEqual([String(own._id)]);
	});
});

describe("a server with an MvM run (#4749)", () => {
	const run = { map: "mvm_decoy", players: 3, totalWaves: 7 };
	const post = async (body: object) =>
		(await (
			await send(admin, "POST", BASE, { serverIds: [online], ...body })
		).json()) as ServerReloadSent;
	const result = (sent: ServerReloadSent) =>
		sent.servers.map((s) => [s.held, s.commandIds.length]);

	test("a plugin waits for a clear yes", async () => {
		await seedLive(idOf(online), run);
		expect(result(await post({ plugin: "titan-mvm" }))).toEqual([[true, 0]]);
		expect(await RconCommandModel.countDocuments({})).toBe(0);
		expect(
			result(await post({ duringRun: true, plugin: "titan-mvm" }))
		).toEqual([[false, 1]]);
	});

	test("phrases and configs do not end a run", async () => {
		await seedLive(idOf(online), run);
		expect(result(await post({ phrases: true }))).toEqual([[false, 1]]);
	});

	test("nobody there, nothing to lose", async () => {
		await seedLive(idOf(online), { ...run, players: 0 });
		expect(result(await post({ plugin: "titan-mvm" }))).toEqual([[false, 1]]);
	});
});

describe("what is refused", () => {
	test("a name with a second command, nothing to reload, no server", async () => {
		for (const body of [
			{ plugin: "rocket; quit", serverIds: [online] },
			{ cfg: "../server.cfg", serverIds: [online] },
			{ serverIds: [online] },
			{ plugin: "rocket", serverIds: [] },
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const res = await send(admin, "POST", BASE, body);
			expect(res.status).toBe(400);
		}
		expect((await send(admin, "GET", `${BASE}?ids=nope`)).status).toBe(400);
		expect(await RconCommandModel.countDocuments({})).toBe(0);
	});

	test("moderators, and a server that does not exist", async () => {
		const body = { plugin: "rocket", serverIds: [online] };
		expect((await send(buildApp("mod"), "POST", BASE, body)).status).toBe(403);
		const gone = await send(admin, "POST", BASE, {
			...body,
			serverIds: [online, String(new mongoose.Types.ObjectId())],
		});
		expect(gone.status).toBe(404);
		expect(await RconCommandModel.countDocuments({})).toBe(0);
	});

	test("a server outside the admin's grant", async () => {
		await RoleGrantModel.create({
			flags: "b",
			nickname: "Limited admin",
			servers: [offline],
			steamId: STAFF_STEAM,
		});
		const res = await send(admin, "POST", BASE, {
			plugin: "rocket",
			serverIds: [online],
		});
		expect(res.status).toBe(403);
		expect(await errorCode(res)).toBe("OUTSIDE_STAFF_SCOPE");
		expect(await RconCommandModel.countDocuments({})).toBe(0);
	});
});
