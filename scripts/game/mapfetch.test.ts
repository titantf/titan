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
	utimesSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { serve, sleep, spawn, spawnSync } from "bun";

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

const helperEnv = () => ({
	PATH: process.env.PATH ?? "/usr/bin:/bin",
	TITAN_TF_DIR: join(root, "tf"),
	TITAN_FASTDL_MAPS: `http://127.0.0.1:${server.port}/tf/maps/`,
	TITAN_MAPCYCLE_FILE: join(root, "mapcycle.txt"),
	TITAN_MAPFETCH_STATE: state,
	TITAN_MIN_FREE_PCT: "0",
});

async function helper(args: string[], env: Record<string, string> = {}) {
	const p = spawn(["python3", "-I", HELPER, ...args], {
		env: { ...helperEnv(), ...env },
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

// Runs the helper's start with a pretended user and owner of maps/, and prints what it switched to.
const AS_USER = `
import importlib.util, os, sys
spec = importlib.util.spec_from_file_location("mapfetch", sys.argv[1])
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
me, owner = int(sys.argv[2]), int(sys.argv[3])
real, calls = os.stat, []
class Owner:
    st_uid, st_gid = owner, owner + 1
os.geteuid = lambda: me
os.stat = lambda p, *a, **k: Owner if p == m.MAPS else real(p, *a, **k)
os.path.isdir = lambda p: True
for n in ("setgroups", "setgid", "setuid"):
    setattr(os, n, lambda v, n=n: calls.append(f"{n} {v}"))
m.status = lambda: {"calls": list(calls)}
m.main(["mapfetch.py", "status"])
`;

describe("mapfetch started as root (#2941)", () => {
	const start = async (me: number, owner: number) => {
		const p = spawn(
			["python3", "-I", "-c", AS_USER, HELPER, String(me), String(owner)],
			{ env: helperEnv(), stdout: "pipe", stderr: "pipe" }
		);
		const out = await new Response(p.stdout).text();
		const err = await new Response(p.stderr).text();
		expect(err).toBe("");
		expect(await p.exited).toBe(0);
		return JSON.parse(out).calls;
	};

	test("goes on as the owner of the maps folder, before it does anything", async () => {
		expect(await start(0, 1001)).toEqual([
			"setgroups []",
			"setgid 1002",
			"setuid 1001",
		]);
	});

	test("changes nothing for the game's own user, or when root owns the folder", async () => {
		expect(await start(1001, 1001)).toEqual([]);
		expect(await start(0, 0)).toEqual([]);
	});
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

	test("a map start gets the missing nav of that map and the next one (#2366)", async () => {
		for (const m of ["mvm_playing", "mvm_upnext"]) {
			writeFileSync(bspOf(m), bsp());
			files.set(`${m}.nav.bz2`, await bzip2(nav(bsp().length)));
		}
		const free = serve({ port: 0, fetch: () => new Response("") });
		const port = String(free.port);
		await free.stop(true);
		const p = spawn(["python3", "-I", HELPER, "serve"], {
			env: { ...helperEnv(), TITAN_MAPFETCH_PORT: port },
			stdout: "ignore",
			stderr: "ignore",
		});
		try {
			const url = `http://127.0.0.1:${port}/played?map=mvm_playing&next=mvm_upnext`;
			const both = () =>
				existsSync(navOf("mvm_playing")) && existsSync(navOf("mvm_upnext"));
			for (let i = 0; i < 100 && !both(); i += 1) {
				await fetch(url).catch(() => null);
				await sleep(100);
			}
			expect(both()).toBe(true);
			expect(saved().current).toBe("mvm_playing");
		} finally {
			p.kill();
			await p.exited;
		}
	}, 20_000);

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

	test("a name that would leave maps/ is refused before anything is fetched", async () => {
		const before = hits.length;
		const r = await helper(["ensure", "../escape", "sub/escape"]);
		expect(r.code).toBe(1);
		expect(r.out).toContain("../escape: bad_name");
		expect(r.out).toContain("sub/escape: bad_name");
		expect(hits.length).toBe(before);
		expect(existsSync(join(root, "tf", "escape.bsp"))).toBe(false);
	});

	test("every map path the helper builds stays under maps/", async () => {
		const script = [
			"import importlib.util, sys",
			"spec = importlib.util.spec_from_file_location('mapfetch', sys.argv[1])",
			"m = importlib.util.module_from_spec(spec)",
			"spec.loader.exec_module(m)",
			"print(m.bsp_path('cp_ok'))",
			"for bad in ('../cp_bad', '/etc/passwd'):",
			"    try:",
			"        print(m.bsp_path(bad))",
			"    except ValueError:",
			"        print('refused')",
		].join("\n");
		const p = spawn(["python3", "-I", "-c", script, HELPER], {
			env: {
				PATH: process.env.PATH ?? "/usr/bin:/bin",
				TITAN_TF_DIR: join(root, "tf"),
			},
			stdout: "pipe",
		});
		const out = await new Response(p.stdout).text();
		expect(await p.exited).toBe(0);
		expect(out.trim().split("\n")).toEqual([
			bspOf("cp_ok"),
			"refused",
			"refused",
		]);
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

	test("eviction deletes what an interrupted download left, never one that may still run", async () => {
		const old = join(maps, ".fetch-old.bz2");
		const live = join(maps, ".fetch-live.bsp");
		writeFileSync(old, "x");
		writeFileSync(live, "x");
		const before = Date.now() / 1000 - 2 * 3600;
		utimesSync(old, before, before);
		expect((await helper(["evict"])).code).toBe(0);
		expect(existsSync(old)).toBe(false);
		expect(existsSync(live)).toBe(true);
		rmSync(live);
	});

	// titantf/titan#1273: a campaign map is never evicted, the temp file is not counted twice, and a
	// map the server must have may go under the 20% floor down to 10% once the rest is evicted.
	test("the disk floor keeps campaign maps and lets them in down to the rotation floor", () => {
		const tf = mkdtempSync(join(tmpdir(), "mapfetch-floor-"));
		mkdirSync(join(tf, "maps"));
		const script = [
			"import collections, importlib.util, os, sys",
			"spec = importlib.util.spec_from_file_location('mapfetch', sys.argv[1])",
			"m = importlib.util.module_from_spec(spec)",
			"spec.loader.exec_module(m)",
			"DU = collections.namedtuple('DU', 'total used free')",
			"other = 0",
			"def du(_):",
			"    used = other + sum(os.path.getsize(os.path.join(m.MAPS, f)) for f in os.listdir(m.MAPS))",
			"    return DU(1000, used, 1000 - used)",
			"m.shutil.disk_usage = du",
			"def case(label, base, tmp, need, low):",
			"    global other",
			"    other = base",
			"    for f in os.listdir(m.MAPS): os.remove(os.path.join(m.MAPS, f))",
			"    for n in ('cp_old', 'cp_older', 'mvm_ma_ep1_3_v4'):",
			"        open(m.bsp_path(n), 'wb').write(b'x' * 50)",
			"    open(os.path.join(m.MAPS, '.fetch-t.bsp'), 'wb').write(b'x' * tmp)",
			"    st = {'maps': {'cp_old': {'played': 2}, 'cp_older': {'played': 1}, 'mvm_ma_ep1_3_v4': {'played': 0}},",
			"          'navs': {}, 'current': '', 'next': ''}",
			"    ok = m.make_room(st, need, written=tmp, low_pct=low)",
			"    print(label, ok, ','.join(sorted(st['maps'])))",
			"case('lru', 450, 0, 250, None)",
			"case('written', 450, 200, 200, None)",
			"case('plain', 700, 120, 120, None)",
			"case('campaign', 700, 120, 120, m.ROTATION_MIN_FREE_PCT)",
		].join("\n");
		const p = spawnSync(["python3", "-I", "-c", script, HELPER], {
			env: {
				PATH: process.env.PATH ?? "/usr/bin:/bin",
				TITAN_TF_DIR: tf,
				TITAN_MAPCYCLE_FILE: join(tf, "none.txt"),
			},
		});
		rmSync(tf, { recursive: true, force: true });
		expect(p.exitCode).toBe(0);
		expect(p.stdout.toString().trim().split("\n")).toEqual([
			"lru True cp_old,mvm_ma_ep1_3_v4",
			"written True cp_old,cp_older,mvm_ma_ep1_3_v4",
			"plain False cp_old,cp_older,mvm_ma_ep1_3_v4",
			"campaign True mvm_ma_ep1_3_v4",
		]);
		expect(p.stderr.toString()).toContain(
			"the disk goes under the 20% free floor, keeping 10%"
		);
	});
});
