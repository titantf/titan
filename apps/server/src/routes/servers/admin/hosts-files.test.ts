// The files of a game server's machine (titantf/titan#666) on a fake panel
// with a small disk of its own: a normal player is refused everywhere, staff
// limited to some servers stay on those, files with keys never come out or go
// in, and every action has its staff log row, also when the machine is slow.
import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import {
	HOST_UPLOAD_BODY_BYTES,
	type HostChange,
	type HostFileContent,
	type HostFileList,
	type ServerHostList,
} from "@hype/contracts/staff-server-hosts";
import { serve, sleep } from "bun";
import { Hono } from "hono";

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

const { hostUploadLimit, isHostUpload } = await import(
	"../../../lib/host-upload-limit"
);
const { hostWait } = await import("../../../services/servers/hosts/change");

const { GameServerModel, RoleGrantModel } = db;
const player = buildApp("user");
const admin = buildApp("admin");
const root = buildApp("root");
const WAIT_MS = hostWait.ms;
/** Long enough for a late log row, short enough for a test. */
const TICK_MS = 10;
const TRIES = 200;

/** Text of a file, or what else is at the path. */
type Node = { link: true } | string | null;
/** The machine's disk; null is a folder. */
const disk = new Map<string, Node>();
let calls: string[] = [];
/** What the panel does with the next change, instead of doing it. */
let onChange: (() => Promise<Response> | Response) | null = null;

const parentOf = (path: string) =>
	path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";

function entryAt(path: string, node: Node) {
	let type = "file";
	if (node === null) {
		type = "directory";
	} else if (typeof node !== "string") {
		type = "symlink";
	}
	return {
		editable: type === "file" && !path.endsWith(".smx"),
		modifiedAt: 1_700_000_000_000,
		name: path.slice(path.lastIndexOf("/") + 1),
		path,
		size: typeof node === "string" ? node.length : 0,
		type,
	};
}

function readAt(route: string, path: string): Response {
	if (route === "/files") {
		const inside = [...disk].filter(([p]) => parentOf(p) === path);
		return Response.json({ entries: inside.map((e) => entryAt(...e)) });
	}
	const node = disk.get(path);
	const text = typeof node === "string" ? node : "";
	return route === "/files/download"
		? new Response(text)
		: Response.json({ content: text, size: text.length });
}

const panel = serve({
	async fetch(req) {
		const url = new URL(req.url);
		const route = url.pathname.replace("/api/servers/test", "");
		calls.push(`${req.method} ${route}`);
		if (req.method === "GET") {
			return readAt(route, url.searchParams.get("path") ?? "");
		}
		if (onChange) {
			return await onChange();
		}
		if (route === "/files/content") {
			const saved = (await req.json()) as { content: string; path: string };
			disk.set(saved.path, saved.content);
		}
		return Response.json({ ok: true });
	},
	hostname: "127.0.0.1",
	port: 0,
});

const ENV = "TITAN_HOSTAGENT_TEST_";
let serverId = "";
let otherId = "";

function clearEnv() {
	for (const key of ["URL", "TOKEN", "SERVER", "WRITES"]) {
		delete process.env[`${ENV}${key}`];
	}
}

beforeAll(connect, 60_000);
beforeEach(async () => {
	await freshData();
	const [mine, other] = await GameServerModel.create([
		{ address: "10.0.0.5:27015", region: "SEA", tags: ["mine"] },
		{ address: "10.0.0.6:27015", region: "SEA", tags: ["other"] },
	]);
	serverId = String(mine?._id);
	otherId = String(other?._id);
	process.env[`${ENV}URL`] = `http://127.0.0.1:${panel.port}`;
	process.env[`${ENV}TOKEN`] = "fake-panel-token-123";
	process.env[`${ENV}SERVER`] = serverId;
	process.env[`${ENV}WRITES`] = "on";
	disk.clear();
	for (const [path, node] of [
		["cfg", null],
		["cfg/maplist.txt", "cp_badlands\n"],
		["cfg/mode.cfg", 'hostname "x"\nrcon_password "hunter2"\n'],
		["cfg/link.txt", { link: true }],
		["addons", null],
		["addons/plugin.smx", "\u0000\u0001"],
		["addons/configs", null],
		["addons/configs/api.cfg", "key"],
		["maps", null],
		["maps/old", null],
		["maps/old/a.txt", "a"],
	] as [string, Node][]) {
		disk.set(path, node);
	}
	calls = [];
	onChange = null;
});
afterEach(() => {
	hostWait.ms = WAIT_MS;
	clearEnv();
});
afterAll(async () => {
	panel.stop(true);
	await disconnect();
});

const base = () => `/admin/hosts/${serverId}`;
const content = (path: string) =>
	`${base()}/files/content?path=${encodeURIComponent(path)}`;
const changes = () => calls.filter((call) => !call.startsWith("GET"));

function upload(
	names: Record<string, string>,
	query = "path=cfg",
	app = admin
) {
	const form = new FormData();
	for (const [name, text] of Object.entries(names)) {
		form.append("files", new File([text], name));
	}
	return app.request(`${base()}/files/upload?${query}`, {
		body: form,
		headers: { "idempotency-key": crypto.randomUUID() },
		method: "POST",
	});
}

/** The log once a row matches: a late one is written after the answer. */
async function logWith(part: string): Promise<string[]> {
	for (let i = 0; i < TRIES; i += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: waits for one row
		const log = (await logMessages()).map(String);
		if (log.some((m) => m.includes(part))) {
			return log;
		}
		await sleep(TICK_MS);
	}
	throw new Error(`No log row with "${part}"`);
}

describe("who may", () => {
	test("a normal player is refused everywhere and nothing reaches the machine", async () => {
		const routes: [string, string, unknown?][] = [
			["GET", "/admin/hosts"],
			["GET", base()],
			["GET", `${base()}/console`],
			["GET", `${base()}/files?path=cfg`],
			["GET", content("cfg/maplist.txt")],
			["GET", `${base()}/files/download?path=cfg/maplist.txt`],
			["GET", `${base()}/backups`],
			["POST", `${base()}/command`, { command: "status" }],
			["POST", `${base()}/power`, { action: "restart" }],
			["POST", `${base()}/backups`, { name: "Mine" }],
			["POST", `${base()}/backups/b1/restore`],
			["DELETE", `${base()}/backups/b1`],
			[
				"PUT",
				`${base()}/files/content`,
				{ content: "x", path: "cfg/maplist.txt" },
			],
			["POST", `${base()}/files/folder`, { path: "cfg/new" }],
			["POST", `${base()}/files/move`, { from: "cfg/maplist.txt", to: "a" }],
			["POST", `${base()}/files/delete`, { paths: ["cfg/maplist.txt"] }],
		];
		const answers = await Promise.all(
			routes.map(([method, path, body]) => send(player, method, path, body))
		);
		expect(answers.map((res) => res.status)).toEqual(routes.map(() => 403));
		expect((await upload({ "a.txt": "a" }, "path=cfg", player)).status).toBe(
			403
		);
		expect(calls).toEqual([]);
		expect(await logMessages()).toEqual([]);
	});

	test("staff limited to some servers see and use only those", async () => {
		await RoleGrantModel.create({
			flags: "b",
			nickname: "Limited",
			servers: ["tag:other"],
			steamId: STAFF_STEAM,
		});
		const list = await send(admin, "GET", "/admin/hosts");
		expect(
			((await list.json()) as ServerHostList).items.map((h) => h.id)
		).toEqual([otherId]);
		for (const res of await Promise.all([
			send(admin, "GET", `${base()}/files`),
			send(admin, "GET", `${base()}/files/download?path=cfg/maplist.txt`),
			send(admin, "POST", `${base()}/power`, { action: "restart" }),
			send(root, "DELETE", `${base()}/backups/b1`),
		])) {
			expect(res.status).toBe(403);
			// biome-ignore lint/performance/noAwaitInLoops: the answers are already here
			expect(await errorCode(res)).toBe("OUTSIDE_STAFF_SCOPE");
		}
		expect(calls).toEqual([]);
	});
});

describe("files with keys stay on the machine", () => {
	test("other spellings of a hidden path are refused on every route", async () => {
		for (const path of [
			"addons/configs/api.cfg",
			"addons//configs/./API.CFG",
			"\\addons\\configs\\api.cfg",
			"addons/configs/databases.cfg.bak",
			"addons/configs/API~1.CFG",
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one spelling at a time keeps failures readable
			const answers = await Promise.all([
				send(admin, "GET", content(path)),
				send(
					admin,
					"GET",
					`${base()}/files/download?path=${encodeURIComponent(path)}`
				),
				send(admin, "PUT", `${base()}/files/content`, { content: "x", path }),
				send(admin, "POST", `${base()}/files/move`, { from: path, to: "x" }),
				send(admin, "POST", `${base()}/files/move`, {
					from: "cfg/maplist.txt",
					to: path,
				}),
				send(admin, "POST", `${base()}/files/delete`, { paths: [path] }),
				send(admin, "POST", `${base()}/files/folder`, { path }),
			]);
			expect(
				answers.map((res) => res.status),
				path
			).toEqual(answers.map(() => 403));
		}
		const out = await send(admin, "GET", content("cfg/../../secret.txt"));
		expect(out.status).toBe(400);
		expect((await upload({ "api.cfg": "x" })).status).toBe(403);
		expect(calls).toEqual([]);
	});

	test("a password inside a file with a plain name does not come out or go in", async () => {
		const answers = await Promise.all([
			send(admin, "GET", content("cfg/mode.cfg")),
			send(admin, "GET", `${base()}/files/download?path=cfg/mode.cfg`),
			send(admin, "PUT", `${base()}/files/content`, {
				content: "x",
				path: "cfg/mode.cfg",
			}),
			send(admin, "PUT", `${base()}/files/content`, {
				content: 'sv_password "hunter2"',
				path: "cfg/maplist.txt",
			}),
			upload({ "new.cfg": "rcon_password hunter2" }),
		]);
		expect(answers.map((res) => res.status)).toEqual(answers.map(() => 403));
		for (const res of answers) {
			// biome-ignore lint/performance/noAwaitInLoops: the answers are already here
			expect(await res.text()).not.toContain("hunter2");
		}
		expect(changes()).toEqual([]);
	});

	test("a link is not followed", async () => {
		expect((await send(admin, "GET", content("cfg/link.txt"))).status).toBe(
			403
		);
		const file = await send(
			admin,
			"GET",
			`${base()}/files/download?path=cfg/link.txt`
		);
		expect(file.status).toBe(403);
		const over = await upload({ "link.txt": "a" }, "path=cfg&replace=1");
		expect(over.status).toBe(400);
		expect(changes()).toEqual([]);
	});

	test("a folder with a hidden file inside is not moved or deleted", async () => {
		const moved = await send(admin, "POST", `${base()}/files/move`, {
			from: "addons",
			to: "maps/addons",
		});
		expect(await errorCode(moved)).toBe("HIDDEN_PATH");
		const gone = await send(admin, "POST", `${base()}/files/delete`, {
			paths: ["cfg/maplist.txt", "addons"],
		});
		expect(await errorCode(gone)).toBe("HIDDEN_PATH");
		expect(changes()).toEqual([]);
		const fine = await send(admin, "POST", `${base()}/files/delete`, {
			paths: ["maps/old"],
		});
		expect(fine.status).toBe(200);
		expect(changes()).toEqual(["POST /files/delete"]);
	});
});

describe("nobody's work is overwritten by accident", () => {
	test("a save is refused when the file changed since it was opened", async () => {
		const opened = await send(admin, "GET", content("cfg/maplist.txt"));
		const { version } = (await opened.json()) as HostFileContent;
		disk.set("cfg/maplist.txt", "pl_upward\n");
		const save = {
			content: "koth_viaduct\n",
			path: "cfg/maplist.txt",
			version,
		};
		const late = await send(admin, "PUT", `${base()}/files/content`, save);
		expect(late.status).toBe(409);
		expect(await errorCode(late)).toBe("FILE_CHANGED");
		expect(disk.get("cfg/maplist.txt")).toBe("pl_upward\n");

		const again = await send(admin, "GET", content("cfg/maplist.txt"));
		const now = (await again.json()) as HostFileContent;
		const first = await send(admin, "PUT", `${base()}/files/content`, {
			...save,
			version: now.version,
		});
		const saved = (await first.json()) as { version: string };
		const second = await send(admin, "PUT", `${base()}/files/content`, {
			...save,
			content: "koth_lakeside\n",
			version: saved.version,
		});
		expect(second.status).toBe(200);
		expect(disk.get("cfg/maplist.txt")).toBe("koth_lakeside\n");
	});

	test("an upload replaces a file only when asked to", async () => {
		const refused = await upload({ "MapList.txt": "a", "new.txt": "b" });
		expect(refused.status).toBe(409);
		expect(await errorCode(refused)).toBe("FILE_EXISTS");
		expect(changes()).toEqual([]);
		const done = await upload({ "maplist.txt": "a" }, "path=cfg&replace=1");
		expect(done.status).toBe(201);
	});

	test("a rename never replaces a file, also in other letter case", async () => {
		const move = (from: string, to: string) =>
			send(admin, "POST", `${base()}/files/move`, { from, to });
		const taken = await move("maps/old/a.txt", "cfg/MapList.txt");
		expect(taken.status).toBe(409);
		expect(await errorCode(taken)).toBe("FILE_EXISTS");
		expect((await move("maps/old/a.txt", "cfg")).status).toBe(400);
		expect(changes()).toEqual([]);
		const own = await move("maps/old/a.txt", "maps/old/A.txt");
		expect(own.status).toBe(200);
	});

	test("an upload over the limit is refused", async () => {
		const app = new Hono();
		app.use((c, next) =>
			isHostUpload(c.req.path) ? hostUploadLimit(c, next) : next()
		);
		app.post("*", async (c) =>
			c.json({ size: (await c.req.arrayBuffer()).byteLength })
		);
		const post = (bytes: number) =>
			app.request(`/api/servers/admin/hosts/${serverId}/files/upload`, {
				body: new Uint8Array(bytes),
				method: "POST",
			});
		expect((await post(HOST_UPLOAD_BODY_BYTES + 1)).status).toBe(413);
		expect((await post(1)).status).toBe(200);
	});
});

describe("the staff log", () => {
	test("every action on a file has its row, opening and downloading too", async () => {
		await send(admin, "GET", content("cfg/maplist.txt"));
		await send(admin, "GET", `${base()}/files/download?path=cfg/maplist.txt`);
		await send(admin, "PUT", `${base()}/files/content`, {
			content: "a",
			path: "cfg/maplist.txt",
		});
		await send(admin, "POST", `${base()}/files/folder`, { path: "cfg/new" });
		await send(admin, "POST", `${base()}/files/move`, {
			from: "cfg/maplist.txt",
			to: "cfg/maps.txt",
		});
		await upload({ "b.txt": "b" });
		await send(admin, "POST", `${base()}/files/delete`, {
			paths: ["cfg/maplist.txt"],
		});
		const log = await logMessages();
		for (const part of [
			"opened cfg/maplist.txt on",
			"downloaded cfg/maplist.txt from",
			"edited cfg/maplist.txt on",
			"made folder cfg/new on",
			"moved cfg/maplist.txt to cfg/maps.txt on",
			"uploaded cfg/b.txt to",
			"deleted cfg/maplist.txt on",
		]) {
			expect(
				log.filter((m) => m.includes(part)),
				part
			).toHaveLength(1);
		}
	});

	test("a slow machine does not hold the page, and a late failure is logged", async () => {
		hostWait.ms = TICK_MS;
		const machine = Promise.withResolvers<Response>();
		onChange = () => machine.promise;
		const res = await send(admin, "POST", `${base()}/power`, {
			action: "start",
		});
		expect(res.status).toBe(200);
		expect((await res.json()) as HostChange).toEqual({
			ok: true,
			pending: true,
		});
		await logWith("still working on it");
		machine.resolve(
			Response.json({ error: { message: "No free slot" } }, { status: 400 })
		);
		await logWith("(failed: No free slot)");
	});

	test("a change that waits in line at the panel is pending", async () => {
		onChange = () => Response.json({ queued: true }, { status: 202 });
		const res = await send(admin, "POST", `${base()}/power`, {
			action: "start",
		});
		expect(((await res.json()) as HostChange).pending).toBe(true);
	});

	test("a change without a clear answer is logged, a refused one is not", async () => {
		const folder = () =>
			send(admin, "POST", `${base()}/files/folder`, { path: "cfg/new" });
		onChange = () => new Response("no", { status: 500 });
		expect((await folder()).status).toBe(502);
		await logWith("gave no clear answer");
		onChange = () => new Response("no", { status: 400 });
		expect((await folder()).status).toBe(409);
		expect(await logMessages()).toHaveLength(1);
	});
});

test("a folder lists what is in it and counts what it keeps back", async () => {
	const res = await send(admin, "GET", `${base()}/files?path=addons/configs`);
	const list = (await res.json()) as HostFileList;
	expect(list.entries).toEqual([]);
	expect(list.hidden).toBe(1);
});
