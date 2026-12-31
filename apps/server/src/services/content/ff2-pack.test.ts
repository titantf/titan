// bun test apps/server/src/services/content/ff2-pack.test.ts
// The Freak Fortress pack (titantf/titan#629): FF2 Rewrite's download rules,
// the repo's boss list, and hashing a file list in its on-disk case.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import {
	FF2_CORE_FILES,
	type Ff2File,
	ff2BossFiles,
	ff2BossList,
	ff2PackFiles,
	parseKeyValues,
} from "./ff2-pack";
import { resolvePathCase, scanContent, scanListedFiles } from "./scan";

const SOURCEMOD = resolve(
	import.meta.dir,
	"../../../../../game/tf/addons/sourcemod"
);
const BASE = "https://fastdl.example.com/tf";

const paths = (files: readonly Ff2File[]) => files.map((f) => f.path);
const boss = (sections: string) => `"character"\n{\n${sections}\n}\n`;

describe("parseKeyValues", () => {
	test("reads quoted and bare tokens, sections and comments", () => {
		const kv = parseKeyValues(
			'"a" { "b" "1" // note "x" "y"\n c d\n "e" { } }'
		);
		expect(kv).toEqual([
			{
				key: "a",
				value: [
					{ key: "b", value: "1" },
					{ key: "c", value: "d" },
					{ key: "e", value: [] },
				],
			},
		]);
	});
});

describe("ff2BossFiles", () => {
	test("download: typed form by the key, plain form by the value", () => {
		const files = ff2BossFiles(
			boss(`"download"
	{
		"models/a/boss"		"mdl"
		"models/a/hat"		"model"
		"materials/a/skin"		"mat"
		"sound/a/x.mp3"		"snd"
		"1"		"sound/a/intro.wav"
		"2"		"materials\\a\\b.vmt"
	}`)
		);
		expect(files).toEqual([
			{ optional: false, path: "models/a/boss.mdl" },
			{ optional: false, path: "models/a/boss.dx90.vtx" },
			{ optional: false, path: "models/a/boss.vvd" },
			{ optional: true, path: "models/a/boss.phy" },
			{ optional: false, path: "models/a/hat.mdl" },
			{ optional: false, path: "models/a/hat.dx90.vtx" },
			{ optional: false, path: "models/a/hat.vvd" },
			{ optional: true, path: "models/a/hat.phy" },
			{ optional: false, path: "materials/a/skin.vtf" },
			{ optional: false, path: "materials/a/skin.vmt" },
			{ optional: false, path: "sound/a/x.mp3" },
			{ optional: false, path: "sound/a/intro.wav" },
			{ optional: false, path: "materials/a/b.vmt" },
		]);
	});

	test("bosses.sp's rules, odd cases included", () => {
		// "sound"[1] is "o": FF2 Rewrite reads it as a model, as here.
		expect(
			paths(ff2BossFiles(boss('"download" { "sound/x" "sound" }')))
		).toEqual([
			"sound/x.mdl",
			"sound/x.dx90.vtx",
			"sound/x.vvd",
			"sound/x.phy",
		]);
		// Equal lengths: the key; one shorter: the value.
		expect(
			paths(ff2BossFiles(boss('"download" { "abc" "xyz" "ab" "cde" }')))
		).toEqual(["abc", "cde"]);
		// mod_download: the value only when it is at least 10 longer.
		expect(
			paths(
				ff2BossFiles(
					boss('"mod_download" { "m" "0123456789a" "n" "0123456789" }')
				)
			)
		).toEqual([
			"0123456789a.mdl",
			"0123456789a.dx90.vtx",
			"0123456789a.vvd",
			"0123456789a.phy",
			"n.mdl",
			"n.dx90.vtx",
			"n.vvd",
			"n.phy",
		]);
	});

	test("a section-valued download key is the file itself", () => {
		const files = ff2BossFiles(
			boss(`"download" { "sound/a/theme.mp3" { "time" "120" } }`)
		);
		expect(paths(files)).toEqual(["sound/a/theme.mp3"]);
	});

	test("mod_download and mat_download add their extensions", () => {
		const files = ff2BossFiles(
			boss(`"mod_download" { "models/b/boss" "" "1" "models/b/other_model" }
	"mat_download" { "materials/b/eyes" "" "1" "materials/b/longer_name" }`)
		);
		expect(paths(files)).toEqual([
			"models/b/boss.mdl",
			"models/b/boss.dx90.vtx",
			"models/b/boss.vvd",
			"models/b/boss.phy",
			"models/b/other_model.mdl",
			"models/b/other_model.dx90.vtx",
			"models/b/other_model.vvd",
			"models/b/other_model.phy",
			"materials/b/eyes.vtf",
			"materials/b/eyes.vmt",
			"materials/b/longer_name.vtf",
			"materials/b/longer_name.vmt",
		]);
	});

	test("filenet sections download too; precache and sound sections don't", () => {
		const files = ff2BossFiles(
			boss(`"filenet_custom" { "1" "sound/c/net.mp3" }
	"precache" { "1" "sound/c/pre.mp3" }
	"mod_precache" { "models/c/pre.mdl" "" }
	"sound_rage" { "1" "sound/c/rage.mp3" }
	"name" "sound/c/not_a_section.mp3"`)
		);
		expect(paths(files)).toEqual(["sound/c/net.mp3"]);
	});

	test("music names, times and slots are not files", () => {
		const files = ff2BossFiles(
			boss(`"download"
	{
		"time1"		"120"
		"name1"		"Some Song"
		"artist1"	"Someone"
		"slot"		"2"
		"vo1"		"1"
		"sound/d/voice_name.mp3"	"snd"
	}`)
		);
		expect(paths(files)).toEqual(["sound/d/voice_name.mp3"]);
	});
});

describe("ff2PackFiles", () => {
	test("FF2's own files, then each listed boss once, sorted and deduped", () => {
		const list = `"Pack" { "bosses" { "one" "" "two" "" "one" "" } }
"Other" { "bosses" { "three" "" } }`;
		const configs: Record<string, string> = {
			one: boss(`"download" { "1" "sound/x/a.mp3" "models/x/m" "mdl" }`),
			two: boss(`"download" { "1" "SOUND/X/A.mp3" "models/x/m.phy" "snd" }`),
		};
		const { files, missingConfigs } = ff2PackFiles(
			list,
			(name) => configs[name] ?? null
		);
		expect(missingConfigs).toEqual(["three"]);
		expect(ff2BossList(list)).toEqual(["one", "two", "three"]);
		const byPath = new Map(files.map((f) => [f.path.toLowerCase(), f]));
		for (const path of FF2_CORE_FILES) {
			expect(byPath.get(path)?.optional).toBe(false);
		}
		expect(byPath.get("sound/x/a.mp3")).toBeDefined();
		expect(
			files.filter((f) => f.path.toLowerCase() === "sound/x/a.mp3")
		).toHaveLength(1);
		// "two" needs the .phy that "one" only sends when it exists.
		expect(byPath.get("models/x/m.phy")?.optional).toBe(false);
		expect(paths(files)).toEqual([...paths(files)].sort());
	});

	test("the repo's boss list: every boss has a config and sends its files", () => {
		const list = readFileSync(
			join(SOURCEMOD, "data/freak_fortress_2/characters.cfg"),
			"utf8"
		);
		const bosses = ff2BossList(list);
		expect(bosses).toContain("blitzkrieg");
		expect(bosses).toContain("epicscout");
		expect(bosses).not.toContain("graymann"); // out for now (#4710)
		const { files, missingConfigs } = ff2PackFiles(list, (name) => {
			try {
				return readFileSync(
					join(SOURCEMOD, "configs/freak_fortress_2", `${name}.cfg`),
					"utf8"
				);
			} catch {
				return null;
			}
		});
		expect(missingConfigs).toEqual([]);
		const all = new Set(paths(files).map((p) => p.toLowerCase()));
		for (const path of FF2_CORE_FILES) {
			expect(all.has(path)).toBe(true);
		}
		expect(all.has("sound/epicscout/epicscout.mp3")).toBe(true);
		expect(files.length).toBeGreaterThan(bosses.length * 5);
		for (const path of all) {
			expect(path).not.toContain("\\");
			expect(path.startsWith("addons/")).toBe(false);
		}
	});
});

describe("scanListedFiles", () => {
	let root: string;

	beforeAll(async () => {
		root = await mkdtemp(join(tmpdir(), "ff2-pack-"));
		await mkdir(join(root, "Models/Boss"), { recursive: true });
		await mkdir(join(root, "sound/boss"), { recursive: true });
		await writeFile(join(root, "Models/Boss/Hale.mdl"), "mdl");
		await writeFile(join(root, "Models/Boss/Hale.vvd"), "vvd");
		await writeFile(join(root, "sound/boss/intro.mp3"), "mp3");
		await writeFile(join(root, "sound/boss/Thumbs.db"), "junk");
		await mkdir(join(root, "custom/b_dome/models/dome"), { recursive: true });
		await mkdir(join(root, "custom/a_dome/models/dome"), { recursive: true });
		await writeFile(join(root, "custom/b_dome/models/dome/dome.mdl"), "b");
		await writeFile(join(root, "custom/a_dome/models/dome/Dome.mdl"), "a");
		await writeFile(join(root, "custom/b_dome/models/dome/dome.vvd"), "b");
	});

	afterAll(async () => {
		await rm(root, { force: true, recursive: true });
	});

	test("resolvePathCase finds the on-disk spelling, or null", async () => {
		expect(await resolvePathCase(root, "models/boss/hale.mdl")).toBe(
			"Models/Boss/Hale.mdl"
		);
		expect(await resolvePathCase(root, "sound/boss/intro.mp3")).toBe(
			"sound/boss/intro.mp3"
		);
		expect(await resolvePathCase(root, "sound/boss/thumbs.db")).toBeNull();
		expect(await resolvePathCase(root, "sound/boss")).toBeNull();
		expect(await resolvePathCase(root, "sound/none.mp3")).toBeNull();
	});

	test("resolvePathCase looks into both spellings of a folder", async () => {
		// Two folders on a server's disk; one on Windows and macOS.
		for (const file of ["CoF/Slower/head.vtf", "cof/slower/hand.vtf"]) {
			const path = join(root, "materials", file);
			// biome-ignore lint/performance/noAwaitInLoops: the order matters
			await mkdir(dirname(path), { recursive: true });
			await writeFile(path, file);
		}
		for (const name of ["head.vtf", "hand.vtf"]) {
			for (const folder of ["CoF/Slower", "cof/slower", "COF/SLOWER"]) {
				// biome-ignore lint/performance/noAwaitInLoops: small tree
				const found = await resolvePathCase(
					root,
					`materials/${folder}/${name}`
				);
				expect(found?.toLowerCase()).toBe(`materials/cof/slower/${name}`);
			}
		}
	});

	test("hashes present files once, reports missing ones, skips optional ones", async () => {
		const result = await scanListedFiles({
			baseUrl: BASE,
			files: [
				{ optional: false, path: "models/boss/hale.mdl" },
				{ optional: false, path: "MODELS/BOSS/HALE.MDL" },
				{ optional: false, path: "models/boss/hale.vvd" },
				{ optional: true, path: "models/boss/hale.phy" },
				{ optional: false, path: "models/boss/hale.dx90.vtx" },
				{ optional: false, path: "sound/boss/intro.mp3" },
				{ optional: false, path: "../outside.txt" },
			],
			root,
		});
		expect(result.files.map((f) => f.path)).toEqual([
			"Models/Boss/Hale.mdl",
			"Models/Boss/Hale.vvd",
			"sound/boss/intro.mp3",
		]);
		expect(
			result.files[0]?.url.startsWith(`${BASE}/Models/Boss/Hale.mdl`)
		).toBe(true);
		expect(result.missing).toEqual(["models/boss/hale.dx90.vtx"]);
		expect(result.skipped).toEqual(["../outside.txt"]);
	});

	test("finds files in custom folders the way the game does", async () => {
		const result = await scanListedFiles({
			baseUrl: BASE,
			files: [
				{ optional: false, path: "models/dome/dome.mdl" },
				{ optional: false, path: "models/dome/dome.vvd" },
			],
			root,
		});
		const sha = (text: string) =>
			createHash("sha256").update(text).digest("hex");
		expect(result.files.map((f) => [f.path, f.sha256, f.size])).toEqual([
			["models/dome/Dome.mdl", sha("a"), 1],
			["models/dome/dome.vvd", sha("b"), 1],
		]);
		expect(result.missing).toEqual([]);
	});

	test("folder packs of the same run leave the listed files out", async () => {
		const { files } = await scanContent({
			baseUrl: BASE,
			dirs: ["Models", "sound"],
			root,
			skip: new Set(["models/boss/hale.mdl", "sound/boss/intro.mp3"]),
		});
		expect(files.map((f) => f.path)).toEqual(["Models/Boss/Hale.vvd"]);
	});
});
