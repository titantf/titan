// The machines the game servers run on (titantf/titan#666): who may do what,
// "not connected" and read only by default, the player guard on stop and
// restart, refused console commands, hidden files, and the staff log row of
// every change. The panel is a fake on this machine that answers like Alchemy.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type {
	HostFileList,
	HostStatus,
	ServerHostList,
} from "@hype/contracts/staff-server-hosts";
import { serve } from "bun";

import {
	buildApp,
	connect,
	db,
	disconnect,
	errorCode,
	freshData,
	logMessages,
	send,
} from "./maps-commands.testing";

const { GameServerModel } = db;
const mod = buildApp("mod");
const admin = buildApp("admin");
const root = buildApp("root");
const TOKEN = "fake-panel-token-123";

interface Seen {
	auth: string | null;
	body: string;
	method: string;
	path: string;
	query: string;
}
const seen: Seen[] = [];
let players = 0;

const ENTRIES = [
	{
		editable: true,
		modifiedAt: 1_700_000_000_000,
		name: "maplist.txt",
		path: "cfg/maplist.txt",
		size: 20,
		type: "file",
	},
	{
		editable: true,
		modifiedAt: 1_700_000_000,
		name: "server.cfg",
		path: "cfg/server.cfg",
		size: 99,
		type: "file",
	},
	{
		editable: false,
		modifiedAt: 0,
		name: ".git",
		path: "cfg/.git",
		size: 0,
		type: "directory",
	},
	{
		editable: false,
		modifiedAt: 0,
		name: "sourcemod",
		path: "cfg/sourcemod",
		size: 0,
		type: "directory",
	},
];

function answer(path: string, url: URL): Response {
	const json = (body: unknown) => Response.json(body);
	if (path === "/stats") {
		return json({
			state: "running",
			stats: {
				cpuPercent: 12,
				diskTotalBytes: 1000,
				diskUsedBytes: 400,
				memoryBytes: 300,
				memoryLimitBytes: 900,
				players: { max: 24, online: players },
				uptimeSeconds: 60,
			},
		});
	}
	if (path === "/console") {
		return json({ lines: ["line one", 7, "line two"] });
	}
	if (path === "/files") {
		const dirs: Record<string, unknown[]> = {
			"": [{ name: "a.txt", path: "a.txt", size: 1, type: "file" }],
			cfg: ENTRIES,
		};
		return json({ entries: dirs[url.searchParams.get("path") ?? ""] ?? [] });
	}
	if (path === "/files/content") {
		return json({ content: "cp_badlands\n", size: 12 });
	}
	if (path === "/files/download") {
		return new Response("file bytes", { headers: { "content-length": "10" } });
	}
	if (path === "/backups") {
		return json({
			agentOnline: true,
			backups: [
				{
					createdAt: "2026-12-01T00:00:00Z",
					id: "b1",
					name: "Before",
					sizeBytes: 5,
					status: "ready",
				},
			],
			offsite: false,
		});
	}
	return json({ ok: true });
}

const panel = serve({
	async fetch(req) {
		const url = new URL(req.url);
		const path = url.pathname.replace("/api/servers/test", "");
		seen.push({
			auth: req.headers.get("authorization"),
			body: req.method === "GET" ? "" : await req.text(),
			method: req.method,
			path,
			query: url.search,
		});
		if (path === "/files/rename") {
			return Response.json(
				{ error: { message: `Target exists ${TOKEN}` } },
				{ status: 400 }
			);
		}
		return answer(path, url);
	},
	hostname: "127.0.0.1",
	port: 0,
});

let serverId = "";
const ENV_KEYS = ["URL", "TOKEN", "SERVER", "WRITES"].map(
	(part) => `TITAN_HOSTAGENT_TEST_${part}`
);

function connectPanel(writes: boolean) {
	process.env.TITAN_HOSTAGENT_TEST_URL = `http://127.0.0.1:${panel.port}`;
	process.env.TITAN_HOSTAGENT_TEST_TOKEN = TOKEN;
	process.env.TITAN_HOSTAGENT_TEST_SERVER = serverId;
	process.env.TITAN_HOSTAGENT_TEST_WRITES = writes ? "on" : "";
}

beforeAll(connect, 60_000);
beforeEach(async () => {
	await freshData();
	for (const key of ENV_KEYS) {
		delete process.env[key];
	}
	serverId = String(
		(await GameServerModel.create({ address: "10.0.0.5:27015", region: "SEA" }))
			._id
	);
	seen.length = 0;
	players = 0;
});
afterAll(async () => {
	panel.stop(true);
	await disconnect();
});

const base = () => `/admin/hosts/${serverId}`;

describe("not connected and read only", () => {
	test("nothing is connected by default and nothing reaches a machine", async () => {
		const list = await send(mod, "GET", "/admin/hosts");
		expect(list.status).toBe(200);
		const [host] = ((await list.json()) as ServerHostList).items;
		expect(host?.kind).toBeNull();
		expect(host?.problem).toContain("Not connected");
		const status = await send(mod, "GET", base());
		expect(status.status).toBe(409);
		expect(await errorCode(status)).toBe("HOST_NOT_CONNECTED");
		expect(seen).toHaveLength(0);
	});

	test("a connected server is read only until changes are switched on", async () => {
		connectPanel(false);
		const status = await send(mod, "GET", base());
		expect(status.status).toBe(200);
		const body = (await status.json()) as HostStatus;
		expect(body.state).toBe("running");
		expect(body.host.writes).toBe(false);
		expect(seen[0]?.auth).toBe(`Bearer ${TOKEN}`);
		const command = await send(admin, "POST", `${base()}/command`, {
			command: "status",
		});
		expect(command.status).toBe(409);
		expect(await errorCode(command)).toBe("HOST_READ_ONLY");
		expect(seen.some((s) => s.path === "/command")).toBe(false);
	});

	test("an address that is not https or on this machine is refused", async () => {
		connectPanel(true);
		process.env.TITAN_HOSTAGENT_TEST_URL = "http://example.com";
		const res = await send(mod, "GET", base());
		expect(await errorCode(res)).toBe("HOST_NOT_CONNECTED");
		expect(seen).toHaveLength(0);
	});
});

describe("roles", () => {
	test("mods see status only; the console, files and power need an admin", async () => {
		connectPanel(true);
		expect((await send(mod, "GET", base())).status).toBe(200);
		for (const path of ["/console", "/files", "/backups"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time keeps failures readable
			expect((await send(mod, "GET", `${base()}${path}`)).status, path).toBe(
				403
			);
		}
		const power = await send(mod, "POST", `${base()}/power`, {
			action: "start",
		});
		expect(power.status).toBe(403);
		const tail = await send(admin, "GET", `${base()}/console`);
		expect(((await tail.json()) as { lines: string[] }).lines).toEqual([
			"line one",
			"line two",
		]);
	});

	test("a restore or a backup delete needs root, and is logged", async () => {
		connectPanel(true);
		const path = `${base()}/backups/b1/restore`;
		expect((await send(admin, "POST", path)).status).toBe(403);
		expect((await send(root, "POST", path, {})).status).toBe(200);
		expect((await send(root, "DELETE", `${base()}/backups/b1`)).status).toBe(
			200
		);
		const log = await logMessages();
		expect(log.some((m) => m.includes("restored backup b1"))).toBe(true);
		expect(log.some((m) => m.includes("deleted backup b1"))).toBe(true);
		const list = await send(admin, "GET", `${base()}/backups`);
		expect(
			((await list.json()) as { items: { status: string }[] }).items[0]?.status
		).toBe("ready");
	});
});

describe("power and console", () => {
	test("stop and restart are refused while players are on, unless forced with a reason", async () => {
		connectPanel(true);
		players = 3;
		const refused = await send(admin, "POST", `${base()}/power`, {
			action: "restart",
		});
		expect(refused.status).toBe(409);
		expect(await errorCode(refused)).toBe("PLAYERS_ONLINE");
		const short = await send(admin, "POST", `${base()}/power`, {
			action: "stop",
			force: true,
			reason: "no",
		});
		expect(short.status).toBe(409);
		expect(seen.some((s) => s.path === "/power")).toBe(false);
		const forced = await send(admin, "POST", `${base()}/power`, {
			action: "restart",
			force: true,
			reason: "Plugin update",
		});
		expect(forced.status).toBe(200);
		expect(seen.find((s) => s.path === "/power")?.body).toBe(
			'{"action":"restart"}'
		);
		expect(
			(await logMessages()).some((m) => m.includes("reason: Plugin update"))
		).toBe(true);
	});

	test("start does not check for players", async () => {
		connectPanel(true);
		players = 5;
		expect(
			(await send(admin, "POST", `${base()}/power`, { action: "start" })).status
		).toBe(200);
	});

	test("commands with secrets or power words are refused before the panel", async () => {
		connectPanel(true);
		for (const command of [
			"rcon_password hunter2",
			"quit",
			"say a; quit",
			"say a\nquit",
			"",
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time keeps failures readable
			const res = await send(admin, "POST", `${base()}/command`, { command });
			expect(res.status, command).toBe(400);
		}
		expect(seen.some((s) => s.path === "/command")).toBe(false);
		const ok = await send(admin, "POST", `${base()}/command`, {
			command: " sm plugins list ",
		});
		expect(ok.status).toBe(200);
		expect(seen.find((s) => s.path === "/command")?.body).toBe(
			'{"command":"sm plugins list"}'
		);
		expect(
			(await logMessages()).some((m) => m.includes('sent "sm plugins list"'))
		).toBe(true);
	});
});

describe("files", () => {
	test("files with secrets and dot folders are not listed, opened or changed", async () => {
		connectPanel(true);
		const list = await send(admin, "GET", `${base()}/files?path=cfg`);
		const body = (await list.json()) as HostFileList;
		expect(body.entries.map((e) => e.name)).toEqual([
			"sourcemod",
			"maplist.txt",
		]);
		expect(body.hidden).toBe(2);
		expect(body.entries[1]?.modifiedAt).toBe(
			new Date(1_700_000_000_000).toISOString()
		);
		const secret = [
			"cfg/server.cfg",
			"cfg/.git/config",
			"addons/sourcemod/configs/databases.cfg",
		];
		const answers = await Promise.all(
			secret.flatMap((path) => [
				send(
					admin,
					"GET",
					`${base()}/files/content?path=${encodeURIComponent(path)}`
				),
				send(admin, "PUT", `${base()}/files/content`, { content: "x", path }),
			])
		);
		expect(answers.map((res) => res.status)).toEqual(
			secret.flatMap(() => [403, 403])
		);
		const out = await send(
			admin,
			"GET",
			`${base()}/files?path=${encodeURIComponent("../etc")}`
		);
		expect(out.status).toBe(400);
	});

	test("open, save and download a file; every change is logged", async () => {
		connectPanel(true);
		const read = await send(
			admin,
			"GET",
			`${base()}/files/content?path=cfg/maplist.txt`
		);
		expect(((await read.json()) as { content: string }).content).toBe(
			"cp_badlands\n"
		);
		const save = await send(admin, "PUT", `${base()}/files/content`, {
			content: "pl_upward\n",
			path: "cfg\\maplist.txt",
		});
		expect(save.status).toBe(200);
		expect(
			JSON.parse(seen.find((s) => s.method === "PUT")?.body ?? "{}")
		).toEqual({
			content: "pl_upward\n",
			path: "cfg/maplist.txt",
		});
		const file = await send(
			admin,
			"GET",
			`${base()}/files/download?path=cfg/maplist.txt`
		);
		expect(file.headers.get("content-disposition")).toBe(
			'attachment; filename="maplist.txt"'
		);
		expect(await file.text()).toBe("file bytes");
		expect(
			(await logMessages()).some((m) => m.includes("edited cfg/maplist.txt"))
		).toBe(true);
	});

	test("an upload goes to the folder; the panel's refusal comes back without the key", async () => {
		connectPanel(true);
		const form = new FormData();
		form.append("files", new File(["abc"], "plugin.smx"));
		const up = await admin.request(`${base()}/files/upload?path=addons`, {
			body: form,
			headers: { "idempotency-key": crypto.randomUUID() },
			method: "POST",
		});
		expect(up.status).toBe(201);
		expect(((await up.json()) as { uploaded: string[] }).uploaded).toEqual([
			"addons/plugin.smx",
		]);
		expect(seen.find((s) => s.path === "/files/upload")?.query).toBe(
			"?path=addons"
		);
		const moved = await send(admin, "POST", `${base()}/files/move`, {
			from: "a.txt",
			to: "b.txt",
		});
		expect(moved.status).toBe(409);
		const text = JSON.stringify(await moved.json());
		expect(text).toContain("Target exists");
		expect(text).not.toContain(TOKEN);
	});

	test("a panel that does not answer is a 502", async () => {
		connectPanel(true);
		process.env.TITAN_HOSTAGENT_TEST_URL = "http://127.0.0.1:1";
		const res = await send(admin, "GET", `${base()}/console`);
		expect(res.status).toBe(502);
		expect(await errorCode(res)).toBe("HOST_UNREACHABLE");
	});
});
