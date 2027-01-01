// Map guard (game/server/mapguard.py, titantf/titan#724): a map that players cannot download
// from FastDL, or whose FastDL copy is not the server's map, disconnects them ("Map is missing").
// The guard keeps such maps out of mapcycle.txt and umc_mapcycle.txt, never the running map, never
// the last map of a list, and never on a FastDL that does not answer. Stock maps (items_game.txt
// master_maps_list) and Workshop entries (#719) always stay. The FastDL here is a local server.

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { serve, spawn } from "bun";

const NODL_LINE = /^\s*"koth_nodl"/m;
const HELPER = resolve(import.meta.dir, "../../game/server/mapguard.py");

function bsp(tag: number): Buffer {
	const b = Buffer.alloc(8 + 64 * 16 + 4 + 64);
	b.write("VBSP", 0, "latin1");
	b.writeInt32LE(20, 4);
	b.writeInt32LE(tag, b.length - 4);
	return b;
}

// scripts/items/items_game.txt naming one stock map, ctf_2fort (a loose maps/ file, as in TF2)
const ITEMS_GAME = `"items_game"
{
	"maps" { "name" "not_a_map_list" }
	"master_maps_list"
	{
		"1"
		{
			"name"	"ctf_2fort"
			"tags" { "name" "nested_not_a_map" }
		}
	}
}
`;

async function bzip2(data: Buffer): Promise<Buffer> {
	const p = spawn(
		[
			"python3",
			"-I",
			"-c",
			"import bz2,sys;sys.stdout.buffer.write(bz2.compress(sys.stdin.buffer.read()))",
		],
		{ stdin: data, stdout: "pipe" }
	);
	const out = Buffer.from(await new Response(p.stdout).arrayBuffer());
	expect(await p.exited).toBe(0);
	return out;
}

let root = "";
let maps = "";
let items = "";
let state = "";
let down = false;
let server: ReturnType<typeof serve>;
const files = new Map<string, Buffer>();
const gets: string[] = [];

const CYCLE = [
	"ctf_2fort",
	"koth_good",
	"koth_fetchable",
	"koth_nodl",
	"koth_differs",
	"koth_running",
	"workshop_123",
	"",
].join("\n");

const UMC = `"umc_mapcycle"
{
    // "Old" { "koth_nodl" {} }
    "Mixed"
    {
        "maps_invote"   "1"
        "koth_good" {}
        "koth_nodl" { "display" "No download" }
        "koth_differs" {}
        "workshop_123" { "display" "A workshop map" }
    }
    "Lonely"
    {
        "koth_lonely" {}
    }
}
`;

async function helper(args: string[]) {
	const p = spawn(["python3", "-I", HELPER, ...args], {
		env: {
			PATH: process.env.PATH ?? "/usr/bin:/bin",
			TITAN_TF_DIR: join(root, "tf"),
			TITAN_FASTDL_MAPS: `http://127.0.0.1:${server.port}/tf/maps/`,
			TITAN_MAPCYCLE_FILE: join(root, "tf", "cfg", "mapcycle.txt"),
			TITAN_UMC_FILE: join(root, "tf", "umc_mapcycle.txt"),
			TITAN_MAPFETCH_STATE: state,
		},
		stdout: "pipe",
		stderr: "pipe",
	});
	const out = await new Response(p.stdout).text();
	const err = await new Response(p.stderr).text();
	return { code: await p.exited, out, err };
}

const cycle = () =>
	readFileSync(join(root, "tf", "cfg", "mapcycle.txt"), "utf8");
const umc = () => readFileSync(join(root, "tf", "umc_mapcycle.txt"), "utf8");
const lists = () => {
	writeFileSync(join(root, "tf", "cfg", "mapcycle.txt"), CYCLE);
	writeFileSync(join(root, "tf", "umc_mapcycle.txt"), UMC);
};

beforeAll(async () => {
	root = mkdtempSync(join(tmpdir(), "mapguard-"));
	maps = join(root, "tf", "maps");
	state = join(root, "state", "maps.json");
	mkdirSync(maps, { recursive: true });
	mkdirSync(join(root, "tf", "cfg"), { recursive: true });
	mkdirSync(join(root, "state"), { recursive: true });
	items = join(root, "tf", "scripts", "items");
	mkdirSync(items, { recursive: true });
	writeFileSync(join(items, "items_game.txt"), ITEMS_GAME);
	writeFileSync(
		state,
		JSON.stringify({ current: "koth_running", maps: {}, navs: {} })
	);
	// on the server: good (same as FastDL), nodl (FastDL lacks it), differs, running, lonely and stock (no FastDL)
	for (const [m, tag] of [
		["koth_good", 1],
		["koth_nodl", 2],
		["koth_differs", 3],
		["koth_running", 4],
		["koth_lonely", 5],
		["ctf_2fort", 7],
	] as const) {
		writeFileSync(join(maps, `${m}.bsp`), bsp(tag));
	}
	files.set("koth_good.bsp.bz2", await bzip2(bsp(1)));
	files.set("koth_differs.bsp.bz2", await bzip2(bsp(99)));
	files.set("koth_fetchable.bsp.bz2", await bzip2(bsp(6)));
	server = serve({
		port: 0,
		hostname: "127.0.0.1",
		fetch(req) {
			if (down) {
				return new Response("busy", { status: 503 });
			}
			const name = new URL(req.url).pathname.replace("/tf/maps/", "");
			const body = files.get(name);
			if (!body) {
				return new Response("not found", { status: 404 });
			}
			if (req.method === "GET") {
				gets.push(name);
			}
			return new Response(req.method === "HEAD" ? null : body, {
				headers: {
					ETag: `"${name}-v1"`,
					"Content-Length": String(body.length),
				},
			});
		},
	});
});

afterAll(() => {
	server?.stop(true);
	if (root) {
		rmSync(root, { recursive: true, force: true });
	}
});

describe("mapfetch guard", () => {
	test("without --apply nothing changes, the failing maps are reported", async () => {
		lists();
		const r = await helper([]);
		expect(r.code).toBe(1);
		const rep = JSON.parse(r.out);
		expect(rep.would_drop).toEqual({
			koth_differs: "differs",
			koth_nodl: "no_download",
		});
		expect(rep.kept_failing).toEqual({
			koth_lonely: "last map of UMC group 'Lonely'",
			koth_running: "running or next map",
		});
		expect(cycle()).toBe(CYCLE);
		expect(umc()).toBe(UMC);
	});

	test("--apply takes them out of both lists and keeps everything else", async () => {
		lists();
		const r = await helper(["--apply"]);
		expect(r.code).toBe(1);
		expect(JSON.parse(r.out).dropped).toEqual({
			koth_differs: "differs",
			koth_nodl: "no_download",
		});
		expect(r.err).toContain("koth_nodl taken out of rotation");
		expect(cycle().split("\n")).toEqual([
			"ctf_2fort",
			"koth_good",
			"koth_fetchable",
			"koth_running",
			"workshop_123",
			"",
		]);
		const u = umc();
		expect(u).not.toMatch(NODL_LINE);
		expect(u).not.toContain('"koth_differs"');
		expect(u).toContain('// "Old" { "koth_nodl" {} }');
		expect(u).toContain('"koth_good" {}');
		expect(u).toContain('"workshop_123" { "display" "A workshop map" }');
		expect(u).toContain('"koth_lonely" {}');
		expect(u).toContain('"maps_invote"   "1"');
	});

	test("a map that players can download again comes back where it was", async () => {
		lists();
		await helper(["--apply"]);
		const cut = cycle();
		const again = await helper(["--apply"]);
		expect(JSON.parse(again.out).dropped).toEqual({
			koth_differs: "differs",
			koth_nodl: "no_download",
		});
		expect(again.err).not.toContain("taken out");
		down = true;
		await helper(["--apply"]);
		down = false;
		expect(cycle()).toBe(cut);
		files.set("koth_nodl.bsp.bz2", await bzip2(bsp(2)));
		try {
			const r = await helper(["--apply", "--quick"]);
			expect(r.err).toContain("koth_nodl is back in rotation");
			expect(JSON.parse(r.out).dropped).toEqual({ koth_differs: "differs" });
			expect(cycle()).toBe(CYCLE.replace("koth_differs\n", ""));
			expect(umc()).toBe(UMC.replace('        "koth_differs" {}\n', ""));
		} finally {
			files.delete("koth_nodl.bsp.bz2");
		}
	});

	test("a list that something else wrote since the cut wins over the kept text", async () => {
		lists();
		await helper(["--apply"]);
		const mine = "ctf_2fort\nkoth_good\n";
		writeFileSync(join(root, "tf", "cfg", "mapcycle.txt"), mine);
		await helper(["--apply"]);
		expect(cycle()).toBe(mine);
	});

	test("an unchanged map is compared once, then read from the cache", async () => {
		lists();
		gets.length = 0;
		await helper([]);
		expect(gets).toEqual([]);
	});

	test("--quick checks only that FastDL has the file", async () => {
		lists();
		const rep = JSON.parse((await helper(["--quick"])).out);
		expect(rep.would_drop).toEqual({ koth_nodl: "no_download" });
	});

	test("without the stock map list a missing FastDL copy takes nothing out", async () => {
		lists();
		const file = join(items, "items_game.txt");
		rmSync(file);
		try {
			const rep = JSON.parse((await helper(["--apply", "--quick"])).out);
			expect(rep.dropped).toEqual({});
			expect(Object.keys(rep.unknown)).toContain("ctf_2fort");
			expect(cycle()).toBe(CYCLE);
		} finally {
			writeFileSync(file, ITEMS_GAME);
		}
	});

	test("a FastDL that does not answer never takes a map out", async () => {
		lists();
		down = true;
		try {
			const r = await helper(["--apply"]);
			const rep = JSON.parse(r.out);
			expect(rep.dropped).toEqual({});
			expect(Object.keys(rep.unknown)).toContain("koth_nodl");
			expect(cycle()).toBe(CYCLE);
			expect(umc()).toBe(UMC);
		} finally {
			down = false;
		}
	});
});
