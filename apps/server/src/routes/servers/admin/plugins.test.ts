// The plugins screen's staff API (titantf/titan#690): mods see what each
// server reported, and which level has a plugin off (titantf/titan#1746). The
// server's exceptions are saved through its config.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type {
	PluginServerList,
	ServerPluginList,
} from "@hype/contracts/staff-server-plugins";

import {
	buildApp,
	connect,
	db,
	disconnect,
	freshData,
	logMessages,
	send,
} from "./maps-commands.testing";

const { GameServerModel } = db;
const { seedLive } = await import(
	"../../../services/servers/live-state/testing"
);
const { recordPluginReport, wantedPlugins } = await import(
	"../../../services/servers/plugins"
);

const admin = buildApp("admin");
const mod = buildApp("mod");
const BASE = "/admin/plugins";

beforeAll(connect, 60_000);
beforeEach(freshData);
afterAll(disconnect);

const plugin = (file: string, status: "running" | "failed" = "running") => ({
	error: status === "failed" ? "Could not load" : "",
	file,
	name: file.replace(".smx", ""),
	status,
	version: "1.0",
});

async function reportedServer() {
	const server = await GameServerModel.create({
		address: "203.0.113.7:27015",
		region: "SEA",
	});
	await recordPluginReport(server._id, [
		plugin("titan-api.smx"),
		plugin("titan-server.smx"),
		plugin("funcommands.smx"),
		plugin("disabled/map-only.smx"),
		plugin("broken.smx", "failed"),
	]);
	return server;
}

const saveExceptions = (
	id: string,
	revision: number,
	plugins: { name: string; on: boolean }[],
	as = admin
) => send(as, "PATCH", `/admin/configs/server-${id}`, { plugins, revision });

describe("reading", () => {
	test("mods see every server; one that never reported is empty", async () => {
		const reported = await reportedServer();
		const quiet = await GameServerModel.create({
			address: "203.0.113.8:27015",
			region: "EU",
		});
		const res = await mod.request(BASE);
		expect(res.status).toBe(200);
		const list = (await res.json()) as PluginServerList;
		const byId = new Map(list.items.map((item) => [item.id, item]));
		expect(byId.get(String(reported._id))).toMatchObject({
			counts: { disabled: 0, failed: 1, running: 4 },
			name: "203.0.113.7:27015",
			offCount: 0,
			revision: 0,
		});
		expect(byId.get(String(quiet._id))).toMatchObject({
			reportedAt: null,
			revision: 0,
		});
		const one = await mod.request(`${BASE}/${quiet._id}`);
		expect(((await one.json()) as ServerPluginList).plugins).toEqual([]);
	});

	test("a server has the same name in the list and on its own page", async () => {
		const server = await reportedServer();
		const id = String(server._id);
		await seedLive(server._id, { hostname: "HK 1 | MvM", map: "mvm_decoy" });
		const list = (await (await mod.request(BASE)).json()) as PluginServerList;
		const one = (await (
			await mod.request(`${BASE}/${id}`)
		).json()) as ServerPluginList;
		expect(list.items.find((item) => item.id === id)?.name).toBe("HK 1 | MvM");
		expect(one.server.name).toBe("HK 1 | MvM");
	});

	test("an unknown server is a 404", async () => {
		const res = await mod.request(
			`${BASE}/${new db.mongoose.Types.ObjectId()}`
		);
		expect(res.status).toBe(404);
	});
});

describe("the exceptions of a server", () => {
	test("mods cannot save them", async () => {
		const server = await reportedServer();
		const res = await saveExceptions(
			String(server._id),
			0,
			[{ name: "funcommands", on: false }],
			mod
		);
		expect(res.status).toBe(403);
		expect((await wantedPlugins(server._id)).off).toEqual([]);
	});

	test("an admin's save changes the list the server reads, and the staff log", async () => {
		const server = await reportedServer();
		const id = String(server._id);
		const res = await saveExceptions(id, 0, [
			{ name: "funcommands", on: false },
			{ name: "titan-api", on: false },
		]);
		expect(res.status).toBe(200);
		expect((await logMessages()).at(-1)).toContain("funcommands");

		const body = (await (
			await mod.request(`${BASE}/${id}`)
		).json()) as ServerPluginList;
		const row = (file: string) => body.plugins.find((p) => p.file === file);
		expect(row("funcommands.smx")).toMatchObject({
			offFrom: "server",
			pending: true,
			wantedOff: true,
		});
		// A core plugin is never off, whatever is saved.
		expect(row("titan-api.smx")).toMatchObject({
			offFrom: null,
			wantedOff: false,
		});
		expect(await wantedPlugins(server._id)).toEqual({
			off: ["funcommands.smx"],
			revision: 1,
			template: null,
		});

		expect((await saveExceptions(id, 1, [])).status).toBe(200);
		expect(await wantedPlugins(server._id)).toEqual({
			off: [],
			revision: 2,
			template: null,
		});
	});
});
