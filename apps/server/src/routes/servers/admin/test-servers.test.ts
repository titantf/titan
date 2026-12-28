// Test servers staff make themselves (titantf/titan#667): who may, that only a
// closed server with "test" in its name is ever touched, and the whole setup
// from an empty machine to the plugin list. Alchemy is a fake on this machine
// and GitHub's files are in memory.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { createHash } from "node:crypto";
import type { HostStatus } from "@hype/contracts/staff-server-hosts";
import type { TestServerList } from "@hype/contracts/staff-test-servers";
import type { TestServerRow } from "@hype/db";
import { serve } from "bun";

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

const PASSWORD_RE = /^[0-9a-f]{16}$/;

const { runTestServerSetups } = await import(
	"../../../services/servers/test-servers/setup"
);
const { consoleWait } = await import(
	"../../../services/servers/test-servers/plugin-list"
);
const { RIPEXT } = await import("../../../services/servers/test-servers/pack");
const { releaseManifest } = await import(
	"../../../services/servers/test-servers/release.testing"
);

const { GameServerModel, TestServerModel } = db;
const mod = buildApp("mod");
const admin = buildApp("admin");
const KEY = "fake-test-key-123";
const ID = "0123456789abcdef01234567";
const BASE = "/admin/test-servers";
/** How the staff log writes it: who, then what. */
const logged = (what: string) => `"Staff <${STAFF_STEAM}><>" ${what}`;

interface FakeServer {
	agentConnected: boolean;
	autoHibernate: { enabled: boolean; idleMinutes: number };
	complimentary: { inbound: string; region: string };
	createdAt: string;
	gameId: string;
	id: string;
	name: string;
	status: string;
	statusMessage: string | null;
}
const newServer = (over: Partial<FakeServer> = {}): FakeServer => ({
	agentConnected: true,
	autoHibernate: { enabled: true, idleMinutes: 15 },
	complimentary: { inbound: "closed", region: "malaysiawest" },
	createdAt: "2026-12-27T00:00:00.000Z",
	gameId: "tf2",
	id: ID,
	name: "Test hats",
	status: "active",
	statusMessage: null,
	...over,
});

let server: FakeServer | null = null;
let playing = true;
let full = false;
let pluginLine = '  02 "Titan Chat" (3.2.5.1) by Titan';
let consoleLines: string[] = [];
/** Method and path of every change, with its body. */
let calls: { body: string; call: string }[] = [];

const refuse = (status: number, code: string) =>
	Response.json({ error: { code, message: code } }, { status });

function command(text: string) {
	if (text === "sm plugins list") {
		consoleLines.push("[SM] Listing 1 plugin:", pluginLine);
	} else {
		consoleLines.push(text.replace("echo ", ""));
	}
}

function answer(method: string, path: string, body: string): Response {
	if (path === "/api/servers") {
		return Response.json({ servers: server ? [server] : [] });
	}
	if (path === "/api/admin/servers") {
		if (full) {
			return refuse(409, "api_key_servers_max");
		}
		const { name, region } = JSON.parse(body);
		server = newServer({
			agentConnected: false,
			complimentary: { inbound: "closed", region },
			name,
			status: "queued",
			statusMessage: "Queued for provisioning",
		});
		return Response.json({ checkoutUrl: null, server });
	}
	if (!(server && path.startsWith(`/api/servers/${ID}`))) {
		return refuse(404, "not_found");
	}
	const rest = path.slice(`/api/servers/${ID}`.length);
	if (rest === "/stats") {
		return Response.json({
			state: "running",
			stats: playing ? { cpuPercent: 1, players: { max: 24, online: 0 } } : {},
		});
	}
	if (rest === "/console") {
		return Response.json({ lines: consoleLines });
	}
	if (rest === "/command") {
		command(JSON.parse(body).command);
	}
	if (rest === "" && method === "DELETE") {
		server.status = "deleting";
	}
	return Response.json(rest === "" ? server : { ok: true });
}

const panel = serve({
	async fetch(req) {
		if (req.headers.get("authorization") !== `Bearer ${KEY}`) {
			return refuse(401, "unauthorized");
		}
		const { pathname } = new URL(req.url);
		const body = req.method === "GET" ? "" : await req.text();
		if (req.method !== "GET") {
			calls.push({
				body,
				call: `${req.method} ${pathname.replace(`/api/servers/${ID}`, "")}`,
			});
		}
		return answer(req.method, pathname, body);
	},
	hostname: "127.0.0.1",
	port: 0,
});

/* GitHub's files: the manifest, the plugins and REST in Pawn. */
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const realFetch = globalThis.fetch;
const realRipext = RIPEXT.sha256;
let pluginZip = "the plugins";
const github = (url: string): Response => {
	if (url.endsWith("/plugins-stable/manifest.json")) {
		return Response.json(releaseManifest(sha("the plugins")));
	}
	return new Response(url.includes("ripext") ? "the extension" : pluginZip);
};
const ENV_KEYS = ["ALCHEMY_API_URL", "ALCHEMY_TEST_API_KEY", "ALCHEMY_API_KEY"];
const oldEnv = new Map(ENV_KEYS.map((key) => [key, process.env[key]]));

beforeAll(async () => {
	await connect();
	consoleWait.ms = 1;
	RIPEXT.sha256 = sha("the extension");
	globalThis.fetch = Object.assign(
		(input: Parameters<typeof fetch>[0], init?: RequestInit) => {
			const url = input instanceof Request ? input.url : String(input);
			return url.startsWith("https://github.com/")
				? Promise.resolve(github(url))
				: realFetch(input, init);
		},
		{ preconnect: realFetch.preconnect }
	);
}, 60_000);
beforeEach(async () => {
	await freshData();
	process.env.ALCHEMY_API_URL = `http://127.0.0.1:${panel.port}`;
	process.env.ALCHEMY_TEST_API_KEY = KEY;
	delete process.env.ALCHEMY_API_KEY;
	server = null;
	playing = true;
	full = false;
	pluginZip = "the plugins";
	pluginLine = '  02 "Titan Chat" (3.2.5.1) by Titan';
	consoleLines = [];
	calls = [];
});
afterAll(async () => {
	globalThis.fetch = realFetch;
	RIPEXT.sha256 = realRipext;
	for (const [key, value] of oldEnv) {
		if (value === undefined) {
			delete process.env[key];
		} else {
			process.env[key] = value;
		}
	}
	panel.stop(true);
	await disconnect();
});

const run = () =>
	runTestServerSetups({
		log: () => undefined,
		signal: new AbortController().signal,
	});
const rowNow = () =>
	TestServerModel.findOne({ serverId: ID }).lean<TestServerRow>();
const callNames = () => calls.map(({ call }) => call);
const make = () =>
	send(admin, "POST", BASE, { name: "hats", region: "malaysiawest" });

describe("who may and what it touches", () => {
	test("mods may not see or make one", async () => {
		expect((await send(mod, "GET", BASE)).status).toBe(403);
		const made = await send(mod, "POST", BASE, {
			name: "hats",
			region: "malaysiawest",
		});
		expect(made.status).toBe(403);
		expect(calls).toHaveLength(0);
	});

	test("without a test key, or with the live one, nothing is called", async () => {
		for (const live of [undefined, KEY]) {
			process.env.ALCHEMY_TEST_API_KEY = live ?? "";
			process.env.ALCHEMY_API_KEY = KEY;
			// biome-ignore lint/performance/noAwaitInLoops: the environment is shared
			const list = await send(admin, "GET", BASE);
			const body = (await list.json()) as TestServerList;
			expect(body.items).toEqual([]);
			expect(body.problem).toContain("not set up yet");
			expect(await errorCode(await make())).toBe("TEST_SERVERS_OFF");
		}
		expect(calls).toHaveLength(0);
	});

	test("a server that is no closed test server is never changed", async () => {
		for (const over of [
			{ name: "titan MvM" },
			{ gameId: "minecraft" },
			{ complimentary: { inbound: "open", region: "eastus" } },
		]) {
			server = newServer(over);
			// biome-ignore lint/performance/noAwaitInLoops: one fake server at a time
			const list = await send(admin, "GET", BASE);
			expect(((await list.json()) as TestServerList).items).toEqual([]);
			for (const [method, path, body] of [
				["POST", "/setup", undefined],
				["POST", "/reset", undefined],
				["POST", "/power", { action: "sleep" }],
				["PATCH", "", { autoStopMinutes: 30 }],
				["DELETE", "", undefined],
			] as const) {
				// biome-ignore lint/performance/noAwaitInLoops: one request at a time keeps failures readable
				const res = await send(admin, method, `${BASE}/${ID}${path}`, body);
				expect(await errorCode(res)).toBe("NOT_A_TEST_SERVER");
			}
		}
		expect(calls).toHaveLength(0);
		expect(await TestServerModel.countDocuments()).toBe(0);
	});

	test("the job stops when a server is no test server any more", async () => {
		server = newServer();
		await send(admin, "POST", `${BASE}/${ID}/reset`);
		server.name = "titan MvM";
		expect(await run()).toMatchObject({ gaveUp: 1 });
		expect(await rowNow()).toMatchObject({ open: false, state: "failed" });
		expect(calls).toHaveLength(0);
	});
});

describe("making one", () => {
	test("goes from an empty machine to running plugins", async () => {
		const made = await make();
		expect(made.status).toBe(201);
		expect(await made.json()).toEqual({ id: ID, ok: true });
		const asked = JSON.parse(calls[0]?.body ?? "{}");
		expect(asked).toMatchObject({
			gameId: "tf2",
			inbound: "closed",
			name: "Test hats",
			region: "malaysiawest",
		});
		expect(await logMessages()).toEqual([
			logged("made test server Test hats in Kuala Lumpur, Malaysia"),
		]);

		// The machine is not there yet.
		expect(await run()).toMatchObject({ later: 1 });
		expect((await rowNow())?.message).toBe("Queued for provisioning");

		// TF2 still downloads.
		Object.assign(server ?? {}, { agentConnected: true, status: "active" });
		playing = false;
		await run();
		expect(await rowNow()).toMatchObject({ open: true, state: "waiting" });
		expect(callNames()).toEqual(["POST /api/admin/servers"]);

		playing = true;
		calls = [];
		await run();
		expect(await rowNow()).toMatchObject({
			open: true,
			state: "restarting",
			version: "3.2.5.1",
		});
		expect(callNames()).toEqual([
			"POST /source-mods/framework/install",
			"POST /files/upload",
			"POST /files/extract",
			"POST /files/extract",
			"POST /files/delete",
			"POST /files/upload",
			"PATCH ",
		]);
		const { paths } = JSON.parse(calls[4]?.body ?? "{}");
		expect(paths).toHaveLength(4);
		expect(paths).toContain("tf/addons/sourcemod/plugins/titan-admin.smx");
		expect(calls[5]?.body).toContain("tf_bot_quota");
		const { variables } = JSON.parse(calls[6]?.body ?? "{}");
		expect(variables.SRCDS_PW).toMatch(PASSWORD_RE);

		expect(await run()).toMatchObject({ ready: 1 });
		expect(await rowNow()).toMatchObject({
			message: "1 plugins run, 1 of them from Titan.",
			open: false,
			state: "ready",
		});
		const list = (await (
			await send(admin, "GET", BASE)
		).json()) as TestServerList;
		expect(list.items[0]).toMatchObject({
			autoStopMinutes: 15,
			name: "Test hats",
			region: "Kuala Lumpur, Malaysia",
			setup: { state: "ready", version: "3.2.5.1" },
			status: "active",
		});
		// It is no game server of the network, but its machine page works.
		expect(await GameServerModel.countDocuments()).toBe(0);
		const page = await send(admin, "GET", `/admin/hosts/${ID}`);
		expect(page.status).toBe(200);
		expect(((await page.json()) as HostStatus).host.name).toBe("Test hats");
	});

	test("says so when there are too many", async () => {
		full = true;
		const made = await make();
		expect(made.status).toBe(409);
		expect(await errorCode(made)).toBe("TEST_SERVERS_FULL");
		expect(await TestServerModel.countDocuments()).toBe(0);
	});
});

describe("the setup", () => {
	const setUp = async () => {
		server ??= newServer();
		await send(admin, "POST", `${BASE}/${ID}/setup`);
	};

	test("puts nothing on it when a download is not the right file", async () => {
		pluginZip = "something else";
		await setUp();
		await run();
		const row = await rowNow();
		expect(row).toMatchObject({ attempts: 1, open: true, state: "installing" });
		expect(row?.message).toContain("sha256");
		expect(calls).toHaveLength(0);
	});

	test("gives up after five failed tries, and starts anew when asked", async () => {
		pluginZip = "something else";
		await setUp();
		for (let i = 0; i < 5; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: the runs follow each other
			await run();
		}
		expect(await rowNow()).toMatchObject({ open: false, state: "failed" });
		await setUp();
		expect(await rowNow()).toMatchObject({ attempts: 0, state: "waiting" });
	});

	test("names a plugin that does not start", async () => {
		pluginLine = '  02 <Failed> "Titan Law" (3.2.5.1) by Titan';
		await setUp();
		await run();
		await run();
		const row = await rowNow();
		expect(row?.state).toBe("failed");
		expect(row?.message).toContain("Titan Law");
	});

	test("waits for a sleeping server and stops after an hour", async () => {
		server = newServer({ agentConnected: false, status: "hibernated" });
		await setUp();
		await run();
		expect((await rowNow())?.message).toContain("Wake it");
		await TestServerModel.updateOne(
			{ serverId: ID },
			{ requestedAt: new Date(Date.now() - 61 * 60_000) }
		);
		expect(await run()).toMatchObject({ gaveUp: 1 });
		expect(calls).toHaveLength(0);
	});

	test("forgets a server that is gone", async () => {
		await setUp();
		server = null;
		expect(await run()).toMatchObject({ deleted: 1 });
		expect(await TestServerModel.countDocuments()).toBe(0);
	});
});

describe("changes to one", () => {
	test("a reset wipes it once and sets it up as new", async () => {
		server = newServer();
		const reset = await send(admin, "POST", `${BASE}/${ID}/reset`);
		expect(reset.status).toBe(200);
		await run();
		expect(calls).toEqual([
			{ body: '{"wipeData":true}', call: "POST /reinstall" },
		]);
		expect(await rowNow()).toMatchObject({ open: true, state: "waiting" });
		expect(await logMessages()).toEqual([
			logged("reset test server Test hats (all its files)"),
		]);
	});

	test("a sleeping one is not reset", async () => {
		server = newServer({ status: "hibernated" });
		const reset = await send(admin, "POST", `${BASE}/${ID}/reset`);
		expect(await errorCode(reset)).toBe("TEST_SERVER_ASLEEP");
		expect(await TestServerModel.countDocuments()).toBe(0);
	});

	test("auto-stop, sleep, wake and delete reach Alchemy and the log", async () => {
		server = newServer();
		const at = `${BASE}/${ID}`;
		await send(admin, "PATCH", at, { autoStopMinutes: 60 });
		await send(admin, "PATCH", at, { autoStopMinutes: null });
		await send(admin, "POST", `${at}/power`, { action: "sleep" });
		await send(admin, "POST", `${at}/power`, { action: "wake" });
		expect((await send(admin, "DELETE", at)).status).toBe(200);
		expect(calls).toEqual([
			{
				body: '{"autoHibernate":{"enabled":true,"idleMinutes":60}}',
				call: "PATCH ",
			},
			{ body: '{"autoHibernate":{"enabled":false}}', call: "PATCH " },
			{ body: "", call: "POST /hibernate" },
			{ body: "", call: "POST /wake" },
			{ body: "", call: "DELETE " },
		]);
		expect(await logMessages()).toHaveLength(5);
		expect(
			(await send(admin, "PATCH", at, { autoStopMinutes: 1 })).status
		).toBe(400);
	});
});
