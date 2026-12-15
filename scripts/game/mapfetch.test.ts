// Map helper (game/server/mapfetch.py): a map comes with its navigation mesh.
// Without <map>.nav, MvM robots never spawn ("No Nav Mesh CPopulationManager::Initialize")
// and bots stand still, so the helper fetches <map>.nav.bz2 from FastDL next to the map.
// The FastDL here is a local server; python3 runs the real helper against it.

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { serve, spawn } from "bun";

const HELPER = resolve(import.meta.dir, "../../game/server/mapfetch.py");

function bsp(): Buffer {
	const b = Buffer.alloc(8 + 64 * 16 + 4 + 64);
	b.write("VBSP", 0, "latin1");
	b.writeInt32LE(20, 4);
	return b;
}

function nav(bspSize: number, magic = 0xfe_ed_fa_ce): Buffer {
	const b = Buffer.alloc(64);
	b.writeUInt32LE(magic, 0);
	b.writeUInt32LE(16, 4); // TF2 nav version
	b.writeUInt32LE(2, 8); // sub-version
	b.writeUInt32LE(bspSize, 12);
	return b;
}

async function bzip2(data: Buffer): Promise<Buffer> {
	const p = spawn(
		[
			"python3",
			"-I",
			"-c",
			"import bz2,sys;sys.stdout.buffer.write(bz2.compress(sys.stdin.buffer.read()))",
		],
		{
			stdin: data,
			stdout: "pipe",
		}
	);
	const out = Buffer.from(await new Response(p.stdout).arrayBuffer());
	expect(await p.exited).toBe(0);
	return out;
}

let root = "";
let maps = "";
let state = "";
let server: ReturnType<typeof serve>;
const files = new Map<string, Buffer>();
const hits: string[] = [];

async function helper(args: string[], env: Record<string, string> = {}) {
	const p = spawn(["python3", "-I", HELPER, ...args], {
		env: {
			PATH: process.env.PATH ?? "/usr/bin:/bin",
			TITAN_TF_DIR: join(root, "tf"),
			TITAN_FASTDL_MAPS: `http://127.0.0.1:${server.port}/tf/maps/`,
			TITAN_MAPCYCLE_FILE: join(root, "mapcycle.txt"),
			TITAN_MAPFETCH_STATE: state,
			TITAN_MIN_FREE_PCT: "0",
			...env,
		},
		stdout: "pipe",
		stderr: "pipe",
	});
	const out = await new Response(p.stdout).text();
	const err = await new Response(p.stderr).text();
	return { code: await p.exited, out, err };
}

const navOf = (m: string) => join(maps, `${m}.nav`);
const bspOf = (m: string) => join(maps, `${m}.bsp`);
const saved = () => JSON.parse(readFileSync(state, "utf8"));

beforeAll(async () => {
	root = mkdtempSync(join(tmpdir(), "mapfetch-"));
	maps = join(root, "tf", "maps");
	state = join(root, "state", "maps.json");
	mkdirSync(maps, { recursive: true });
	writeFileSync(join(root, "mapcycle.txt"), "mvm_keep\n");
	const map = bsp();
	for (const m of ["mvm_withnav", "mvm_nonav", "mvm_badnav", "mvm_old"]) {
		files.set(`${m}.bsp.bz2`, await bzip2(map));
	}
	files.set("mvm_withnav.nav.bz2", await bzip2(nav(map.length)));
	files.set("mvm_badnav.nav.bz2", await bzip2(nav(map.length, 0x12_34_56_78)));
	files.set("mvm_byhand.nav.bz2", await bzip2(nav(map.length)));
	files.set("mvm_old.nav.bz2", await bzip2(nav(map.length)));
	server = serve({
		port: 0,
		hostname: "127.0.0.1",
		fetch(req) {
			const name = new URL(req.url).pathname.replace("/tf/maps/", "");
			hits.push(name);
			const body = files.get(name);
			return body
				? new Response(body)
				: new Response("not found", { status: 404 });
		},
	});
});

afterAll(() => {
	server?.stop(true);
	if (root) {
		rmSync(root, { recursive: true, force: true });
	}
});

describe("mapfetch nav meshes", () => {
	test("a fetched map comes with its nav", async () => {
		const r = await helper(["ensure", "mvm_withnav"]);
		expect(r.code).toBe(0);
		expect(r.out).toContain("mvm_withnav: fetched");
		expect(existsSync(bspOf("mvm_withnav"))).toBe(true);
		expect(readFileSync(navOf("mvm_withnav")).readUInt32LE(0)).toBe(
			0xfe_ed_fa_ce
		);
		expect(saved().navs.mvm_withnav.status).toBe("fetched");
	});

	test("a map already on disk without a nav gets it (the live MvM fix)", async () => {
		writeFileSync(bspOf("mvm_byhand"), bsp());
		const r = await helper(["ensure", "mvm_byhand"]);
		expect(r.code).toBe(0);
		expect(r.out).toContain("mvm_byhand: present");
		expect(existsSync(navOf("mvm_byhand"))).toBe(true);
	});

	test("a missing nav does not block the map and is not asked again right away", async () => {
		const r = await helper(["ensure", "mvm_nonav"]);
		expect(r.code).toBe(0);
		expect(existsSync(bspOf("mvm_nonav"))).toBe(true);
		expect(existsSync(navOf("mvm_nonav"))).toBe(false);
		expect(saved().navs.mvm_nonav.status).toBe("not_found");
		const before = hits.filter((h) => h === "mvm_nonav.nav.bz2").length;
		expect((await helper(["ensure", "mvm_nonav"])).code).toBe(0);
		expect(hits.filter((h) => h === "mvm_nonav.nav.bz2").length).toBe(before);
		// after the retry window it asks again
		await helper(["ensure", "mvm_nonav"], { TITAN_NAV_RETRY_S: "0" });
		expect(hits.filter((h) => h === "mvm_nonav.nav.bz2").length).toBe(
			before + 1
		);
	});

	test("a file that is not a nav is refused and nothing is left in maps/", async () => {
		const r = await helper(["ensure", "mvm_badnav"]);
		expect(r.code).toBe(0);
		expect(existsSync(navOf("mvm_badnav"))).toBe(false);
		expect(saved().navs.mvm_badnav.status).toBe("bad_file");
		expect(r.err).toContain("not a NAV file");
		expect(readdirSync(maps).filter((f) => f.startsWith(".fetch-"))).toEqual(
			[]
		);
	});

	test("a nav already on disk is kept and not fetched", async () => {
		writeFileSync(bspOf("mvm_keep"), bsp());
		writeFileSync(navOf("mvm_keep"), "hand made");
		await helper(["ensure", "mvm_keep"]);
		expect(readFileSync(navOf("mvm_keep"), "utf8")).toBe("hand made");
		expect(hits).not.toContain("mvm_keep.nav.bz2");
	});

	test("eviction deletes a downloaded map with its nav, never a hand-placed nav", async () => {
		expect((await helper(["ensure", "mvm_old"])).code).toBe(0);
		expect(existsSync(navOf("mvm_old"))).toBe(true);
		const r = await helper(["evict"], { TITAN_MAP_CAP_GB: "0" });
		expect(r.err).toContain("evicted mvm_old");
		expect(existsSync(bspOf("mvm_old"))).toBe(false);
		expect(existsSync(navOf("mvm_old"))).toBe(false);
		expect(saved().navs.mvm_old).toBeUndefined();
		// the hand-placed map and nav are not managed: untouched
		expect(existsSync(navOf("mvm_keep"))).toBe(true);
		expect(existsSync(bspOf("mvm_byhand"))).toBe(true);
	});
});
