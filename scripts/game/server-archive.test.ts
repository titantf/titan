// game/server/server-archive.sh takes the files only a running game server has to one set up from zero.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "bun";

const root = resolve(import.meta.dir, "../..");
const script = join(root, "game/server/server-archive.sh");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const SM = "addons/sourcemod";
const MISSIONS = /^[1-9]\d* missions only a running server has: mvm_/m;
const NEW_SETTINGS = /\{ defaults; printf .* TITAN_CBASENPC=1; \} > "\$ENV"/;
const JOURNAL = /printf '\[Journal\]/g;
let dir: string;

const run = (tf: string, args: string[], env = {}, stdin?: Uint8Array) =>
	spawnSync(["bash", script, ...args], {
		env: {
			...process.env,
			TITAN_TF: join(dir, tf),
			TITAN_ENV: join(dir, "none.env"),
			TITAN_PULL: join(dir, "pull"),
			...env,
		},
		stdin: stdin ?? "ignore",
	});
const put = (tf: string, path: string, text = path) => {
	const file = join(dir, tf, path);
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, text);
};
const has = (tf: string, path: string) => existsSync(join(dir, tf, path));

beforeAll(() => {
	dir = mkdtempSync(join(tmpdir(), "server-archive-"));
	put("pull", "mvm.env");
	for (const tf of ["old", "new"]) {
		put(tf, `${SM}/plugins/disabled/rtd.smx`, tf);
		put(tf, `${SM}/extensions/a.ext.so`, tf);
		put(tf, `${SM}/gamedata/a.txt`, tf);
		put(tf, `${SM}/translations/a.txt`, tf);
	}
	put("old", `${SM}/plugins/disabled/hub/nativevotes.smx`);
	put("old", `${SM}/plugins/disabled/titan-old.smx`);
	put("old", `${SM}/extensions/a.autoload`);
	put("old", `${SM}/configs/keys.cfg`, "secret");
	put("old", `${SM}/configs/keys.cfg.bak-1`, "secret");
	put("old", `${SM}/gamedata/a.txt.bak-1`);
	put("old", `${SM}/translations/lost.smx`);
	put("old", "custom/titan-mvm-archive/scripts/population/mvm_a.pop");
	put("old", "maps/cp_steel.nav");
	put("old", "maps/cp_other.nav");
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("server-archive.sh", () => {
	test("brings what is missing, replaces nothing, and leaves configs and our own plugins", () => {
		const packed = run("old", ["pack"]);
		expect(packed.exitCode).toBe(0);
		expect(packed.stderr.toString()).toContain("  keys.cfg");
		expect(packed.stderr.toString()).not.toContain("secret");
		expect(packed.stderr.toString()).not.toContain(".bak");
		const unpacked = run("new", ["unpack"], {}, packed.stdout);
		expect(unpacked.stderr.toString()).toBe("");
		expect(unpacked.exitCode).toBe(0);
		expect(has("new", `${SM}/plugins/disabled/hub/nativevotes.smx`)).toBe(true);
		expect(
			has("new", "custom/titan-mvm-archive/scripts/population/mvm_a.pop")
		).toBe(true);
		expect(has("new", "maps/cp_steel.nav")).toBe(true);
		expect(
			readFileSync(join(dir, "new", SM, "plugins/disabled/rtd.smx"), "utf8")
		).toBe("new");
		for (const p of [
			"maps/cp_other.nav",
			`${SM}/plugins/disabled/titan-old.smx`,
			`${SM}/extensions/a.autoload`,
			`${SM}/configs/keys.cfg`,
			`${SM}/gamedata/a.txt.bak-1`,
			`${SM}/translations/lost.smx`,
		]) {
			expect(has("new", p)).toBe(false);
		}
	});

	test("refuses an archive with a file outside its folders", () => {
		put("bad", "cfg/server.cfg");
		const tar = spawnSync(["tar", "-cz", "cfg/server.cfg"], {
			cwd: join(dir, "bad"),
		});
		const r = run("new", ["unpack"], {}, tar.stdout);
		expect(r.exitCode).toBe(2);
		expect(r.stderr.toString()).toContain("nothing unpacked");
		expect(has("new", "cfg/server.cfg")).toBe(false);
	});

	test("check names what the settings ask for, and nothing on a plain server", () => {
		put("empty", `${SM}/plugins/titan-api.smx`);
		const plain = run("empty", ["check"]);
		expect([plain.exitCode, plain.stdout.toString()]).toEqual([0, ""]);
		const mvm = run("empty", ["check"], {
			TITAN_GAMEMODES: "mvm",
			TITAN_HUB_PLUGINS: "comcycle",
		}).stdout.toString();
		expect(mvm).toContain(
			"plugins only a running server has: comcycle nativevotes"
		);
		expect(mvm).toMatch(MISSIONS);
		expect(mvm).toContain(
			"3 navigation meshes only a running server has: cp_steel cp_degrootkeep cp_yukon_final"
		);
		expect(run("empty", ["check", "mvm"]).stdout.toString()).toMatch(MISSIONS);
	});

	test("check names a server without plugin updates", () => {
		put("empty", `${SM}/plugins/titan-api.smx`);
		const r = run("empty", ["check"], { TITAN_PULL: join(dir, "no-pull") });
		expect([r.exitCode, r.stdout.toString()]).toEqual([
			0,
			"no plugin updates: plugin-pull-install.sh never ran here\n",
		]);
	});

	test("check is content with a plugin that is always loaded", () => {
		// the line starts with how many are missing
		const missing = () =>
			Number.parseInt(
				run("scp", ["check"], { TITAN_GAMEMODES: "1" }).stdout.toString(),
				10
			);
		put("scp", `${SM}/plugins/titan-api.smx`);
		const before = missing();
		expect(before).toBeGreaterThan(1);
		put("scp", `${SM}/plugins/tf2attributes.smx`);
		expect(missing()).toBe(before - 1);
	});
});

describe("a server set up from zero", () => {
	test("has CBaseNPC on, an older settings file keeps its choice (#1289)", () => {
		const setup = read("game/server/setup.sh");
		const defaults = setup.slice(
			setup.indexOf("defaults() {"),
			setup.indexOf("\nEOF\n")
		);
		expect(defaults).not.toContain("TITAN_CBASENPC");
		expect(setup).toMatch(NEW_SETTINGS);
		expect(setup).toContain('bash "$G/server/server-archive.sh" check');
	});

	test("gets all three console log settings from one place", () => {
		const systemd = read("game/server/setup-systemd.sh");
		expect(systemd.match(JOURNAL)).toHaveLength(1);
		expect(systemd).toContain(
			"'[Journal]\\nSplitMode=none\\nSystemMaxUse=2000M\\nSystemKeepFree=2G\\n'"
		);
	});
});
