// Mode packs from files on disk: definitions, sources and the pack plan.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { access, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { FF2_PACK } from "./ff2-pack";
import {
	buildModeFiles,
	type ModeBuildOptions,
	readManifestFile,
	readModeReferences,
} from "./mode-build";
import {
	MODE_PACKS,
	type ModePack,
	MVM_PACK,
	selectModePacks,
} from "./mode-packs";
import { formatModeBuild } from "./mode-report";
import { makeMdl, makeSmx, makeVpk } from "./source-fixtures";
import { readStockPaths } from "./stock-files";

const GAME = resolve(import.meta.dir, "../../../../../game");
const MAP_CONFIGS = join(GAME, "custom/hub/map-cfg");
const PLUGIN_SOURCES = join(GAME, "server/plugins");
const EXCLUDE_RE = /^maps\/x_(?:one|b)\.bsp$|\.wav$/iu;
const MODE: ModePack = {
	configs: ["configs/boss/", "configs/gone.cfg"],
	description: "",
	excludePacks: ["core"],
	key: "mode-x",
	mapConfigs: ["x/x_.cfg"],
	mapPrefixes: ["x_"],
	name: "X",
	plugins: ["plugins/extra.smx"],
};
const paths = (files: readonly { path: string }[]) =>
	files.map(({ path }) => path);
const entry = (path: string) => ({
	path,
	sha256: "0".repeat(64),
	size: 1,
	url: `https://cdn.example.com/${path}`,
});

describe("MODE_PACKS", () => {
	test("has the packs of every mode, each with sources that exist", async () => {
		expect(MODE_PACKS.map((mode) => mode.key)).toEqual([
			"mode-mvm",
			"maps-mvm",
			"mode-vsh",
			"mode-deathrun",
			"mode-surf",
			"mode-jump",
			"mode-prophunt",
			"mode-szf",
			"mode-sf2",
			"maps-slender",
			"mode-zombie",
			"mode-dodgeball",
		]);
		// The maps of MvM are packs of their own.
		expect(MVM_PACK.excludePacks).toEqual(["core"]);
		expect(MVM_PACK.mapPrefixes).toEqual([]);
		for (const path of MODE_PACKS.flatMap((mode) => mode.lists ?? [])) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential by design
			await access(join(GAME, path));
		}
		// Two packs leave out one more.
		const alsoOut: Record<string, string[]> = {
			"maps-mvm": ["maps-ma"],
			"mode-vsh": [FF2_PACK.key],
		};
		for (const mode of MODE_PACKS.filter((other) => other !== MVM_PACK)) {
			expect(mode.excludePacks).toEqual([
				"core",
				"mode-mvm",
				...(alsoOut[mode.key] ?? []),
			]);
			// Slender Fortress has its maps in maps-slender.
			expect(mode.mapPrefixes.length > 0).toBe(mode.key !== "mode-sf2");
			for (const path of mode.mapConfigs) {
				// biome-ignore lint/performance/noAwaitInLoops: sequential by design
				await access(join(MAP_CONFIGS, path));
			}
		}
		// Slender Fortress comes from titan's fork (game/scripts/fetch-sf2.sh,
		// #1737), so its folder is not in a plain checkout; its pin is.
		const [slender] = selectModePacks("mode-sf2");
		expect(slender?.sources).toEqual(["slender/source/"]);
		await access(join(PLUGIN_SOURCES, "slender/fork.env"));
		const others = MODE_PACKS.filter((mode) => mode !== slender);
		for (const path of others.flatMap((mode) => mode.sources ?? [])) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential by design
			await access(join(PLUGIN_SOURCES, path));
		}
		expect(selectModePacks("maps-slender")[0]).toMatchObject({
			configs: [],
			mapPrefixes: ["slender_"],
			plugins: [],
		});
	});
	test("MvM takes the files its lists and the Amplifier's source name", async () => {
		const { missingSources, refs } = await readModeReferences(MVM_PACK, {
			game: GAME,
			mapConfigs: MAP_CONFIGS,
			pluginSources: PLUGIN_SOURCES,
			sourcemod: join(GAME, "tf/addons/sourcemod"),
		});
		expect(missingSources).toEqual([]);
		for (const [path, from] of [
			["materials/color/white.vtf", "custom/mvm/mode-mvm-additions.txt"],
			[
				"sound/titan/ma_music_ep15/ma_music_ep15_1.mp3",
				"server/ma-music-files.txt",
			],
			[
				"models/buildables/amplifier_test/amplifier.mdl",
				"server/plugins/Amplifier.sp",
			],
		] as const) {
			expect(refs.get(path)).toBe(`game/${from}`);
		}
		// A list row never becomes a wildcard, nor a map or script a file.
		const listed = [...refs].filter(([, from]) => from.endsWith(".txt"));
		expect(listed.length).toBeGreaterThan(1000);
		expect(
			listed.filter(
				([path]) =>
					path.includes("*") ||
					path.startsWith("maps/") ||
					path.startsWith("scripts/")
			)
		).toEqual([]);
	});
	test("Prop Hunt takes the sounds of the settings file that setup downloads", async () => {
		const [mode] = selectModePacks("mode-prophunt");
		const { refs } = await readModeReferences(mode as ModePack, {
			game: GAME,
			mapConfigs: MAP_CONFIGS,
			sourcemod: join(GAME, "tf/addons/sourcemod"),
		});
		expect([...refs.keys()]).toEqual(
			expect.arrayContaining([
				"sound/prophunt/found.mp3",
				"sound/prophunt/oneandonly.mp3",
				"sound/prophunt/snaaake.mp3",
			])
		);
	});
	test("Slender Fortress takes the overlays on the server's disk (#2076)", async () => {
		const [mode] = selectModePacks("mode-sf2");
		const { refs } = await readModeReferences(mode as ModePack, {
			game: GAME,
			mapConfigs: MAP_CONFIGS,
			sourcemod: join(GAME, "tf/addons/sourcemod"),
		});
		for (const name of ["ghostcamera", "newcamerahud_3", "nofilmgrain"]) {
			for (const extension of ["vmt", "vtf"]) {
				expect(
					refs.get(`materials/overlays/slender/${name}.${extension}`)
				).toBe("game/server/slender-files.txt");
			}
		}
	});
	test("selects by key, or all", () => {
		expect(selectModePacks("all")).toEqual(MODE_PACKS);
		expect(selectModePacks("mode-szf").map(({ key }) => key)).toEqual([
			"mode-szf",
		]);
		expect(() => selectModePacks("mode-nope")).toThrow("mode-nope");
	});
	test("mode-szf leaves out a map that cannot load (#708) and the old versions of Workshop maps (#1927)", () => {
		expect(selectModePacks("mode-szf")[0]?.leaveOutMaps).toEqual([
			"szf_isaac_v2_2",
			"szf_toyfortressnight_v10",
			"szf_turtle_attack_v6e",
			"szf_turtle_defense_v2c",
		]);
	});
});

describe("buildModeFiles", () => {
	let dir: string;
	let options: ModeBuildOptions;

	beforeAll(async () => {
		dir = await mkdtemp(join(tmpdir(), "mode-build-"));
		const files: Record<string, Buffer | string> = {
			"game/lists/x.txt":
				"models/boss/a.mdl\tmode-x\nsound/core.wav\tcore\nsound/live.wav\tmode-x\nsound/none.wav\tmode-x\nsound/ui/duel.wav\tstock\n",
			"hl2/hl2_misc_dir.vpk": makeVpk([["wav", "sound/UI", "Duel"]]),
			"map-cfg/x/x_.cfg": "sm plugins load disabled/x/x\n",
			"root/custom/extra/sound/x/extra.wav": "e",
			"root/maps/X_one.bsp": "map",
			"root/maps/x_one.nav": "nav",
			"root/maps/y_two.bsp": "map",
			"root/models/Boss/a.mdl": makeMdl(),
			"root/models/Boss/a.vvd": "v",
			"root/sound/core.wav": "c",
			"root/sound/x/empty.wav": "",
			"sm/configs/boss/one/a.cfg":
				'"model" "models/boss/a.mdl" "s" "sound/none.wav"',
			"sm/plugins/disabled/x/x.smx": makeSmx(["ui/duel.wav", "core.wav"]),
			"sm/plugins/extra.smx": makeSmx(["x/extra.wav", "x/empty.wav"]),
			"src/x/include/x.inc": 'PrecacheSound("x/intro.mp3");\n',
			"src/x/notes.txt": '"sound/x/notes.wav"\n',
			"src/x/x.sp": '#define PAGE "models/x/page.mdl"\n// "sound/x/old.wav"\n',
		};
		await Promise.all(
			Object.entries(files).map(async ([path, data]) => {
				await mkdir(dirname(join(dir, path)), { recursive: true });
				await writeFile(join(dir, path), data);
			})
		);
		options = {
			baseUrl: "https://cdn.example.com/mode-x",
			mapConfigs: join(dir, "map-cfg"),
			published: new Map([["core", [entry("sound/core.wav")]]]),
			root: join(dir, "root"),
			sourcemod: join(dir, "sm"),
			stock: await readStockPaths([join(dir, "hl2")]),
		};
	});
	afterAll(() => rm(dir, { force: true, recursive: true }));

	test("takes references from map configs, plugins and config folders", async () => {
		const { missingSources, refs } = await readModeReferences(MODE, options);
		expect(Object.fromEntries(refs)).toEqual({
			"models/boss/a.mdl": "configs/boss/one/a.cfg",
			"sound/core.wav": "plugins/disabled/x/x.smx",
			"sound/none.wav": "configs/boss/one/a.cfg",
			"sound/ui/duel.wav": "plugins/disabled/x/x.smx",
			"sound/x/empty.wav": "plugins/extra.smx",
			"sound/x/extra.wav": "plugins/extra.smx",
		});
		expect(missingSources).toEqual(["configs/gone.cfg"]);
	});

	test("takes the mode's own assets from its plugin sources", async () => {
		const mode: ModePack = {
			...MODE,
			configs: [],
			mapConfigs: [],
			plugins: [],
			sources: ["x/", "gone/"],
		};
		const pluginSources = join(dir, "src");
		const read = await readModeReferences(mode, { ...options, pluginSources });
		expect(Object.fromEntries(read.refs)).toEqual({
			"models/x/page.mdl": "game/server/plugins/x/x.sp",
			"sound/x/intro.mp3": "game/server/plugins/x/include/x.inc",
		});
		expect(read.missingSources).toEqual(["game/server/plugins/gone/"]);
		const without = await readModeReferences(mode, options);
		expect(without.refs.size).toBe(0);
		expect(without.missingSources).toEqual([
			"game/server/plugins/x/",
			"game/server/plugins/gone/",
		]);
	});

	test("holds the mode's maps and assets and reports the rest", async () => {
		const build = await buildModeFiles(MODE, options);
		expect(paths(build.maps)).toEqual(["maps/X_one.bsp"]);
		expect(paths(build.assets)).toEqual([
			"models/Boss/a.mdl",
			"models/Boss/a.vvd",
			"sound/x/extra.wav",
		]);
		expect(build.assets[2]).toMatchObject({ size: 1 });
		expect(build.assets[2]?.url).toStartWith(
			"https://cdn.example.com/mode-x/sound/x/extra.wav?v="
		);
		expect(build.excluded).toEqual(["sound/core.wav"]);
		expect(build.stock).toBe(1);
		expect(formatModeBuild("mode-x", build, "1 KB")).toBe(
			[
				"mode-x: 3 assets (1 KB), 1 maps from the root, 0 published maps kept; left out 1 stock files and 1 in other packs",
				"  plugins or configs not found (1):",
				"    configs/gone.cfg",
				"  named but not in the content root (1):",
				"    sound/none.wav <- configs/boss/one/a.cfg",
				"  case differs from the file (1):",
				"    models/boss/a.mdl is models/Boss/a.mdl <- configs/boss/one/a.cfg",
				"  left out (empty file) (1):",
				"    sound/x/empty.wav",
			].join("\n")
		);
	});

	test("keeps the published maps the root lacks, and nothing else", async () => {
		const published = new Map([
			...options.published,
			[
				"mode-x",
				[
					entry("maps/x_one.bsp"),
					entry("maps/x_b.bsp"),
					entry("sound/old.wav"),
				],
			],
		] as const);
		const build = await buildModeFiles(MODE, { ...options, published });
		expect(paths(build.maps)).toEqual(["maps/X_one.bsp"]);
		expect(build.keptMaps).toEqual([entry("maps/x_b.bsp")]);
	});

	test("a pack of lists keeps published files and needs no maps", async () => {
		const mode: ModePack = {
			...MODE,
			configs: [],
			keepPublished: true,
			lists: ["lists/x.txt"],
			mapConfigs: [],
			mapPrefixes: [],
			plugins: [],
		};
		const other = { ...entry("sound/same.wav"), sha256: "1".repeat(64) };
		const live = [
			entry("models/boss/a.mdl"),
			entry("models/old.mdl"),
			entry("sound/core.wav"),
			entry("sound/live.wav"),
			entry("sound/same.wav"),
		];
		const listed = { ...options, game: join(dir, "game") };
		const build = await buildModeFiles(mode, {
			...listed,
			published: new Map([
				["core", [entry("sound/core.wav"), other]],
				["mode-x", live],
			]),
		});
		expect(build.maps).toEqual([]);
		expect(build.keptMaps).toEqual([]);
		// The list's model, with its companion; core and stock files are out.
		expect(paths(build.assets)).toEqual([
			"models/Boss/a.mdl",
			"models/Boss/a.vvd",
		]);
		// Core's sound/core.wav is the same file, its sound/same.wav is not.
		expect(paths(build.keptAssets)).toEqual([
			"models/old.mdl",
			"sound/live.wav",
			"sound/same.wav",
		]);
		expect(build.missing).toEqual([
			{ from: "game/lists/x.txt", path: "sound/none.wav" },
		]);
		expect(formatModeBuild("mode-x", build, "1 KB")).toStartWith(
			"mode-x: 2 assets (1 KB), 0 maps from the root, 0 published maps kept, 3 other published files kept; left out 1 stock files and 1 in other packs"
		);
		// Without its live list the pack would lose those files.
		await expect(buildModeFiles(mode, listed)).rejects.toThrow("published");
		const without = await readModeReferences(mode, options);
		expect(without.missingSources).toEqual(["game/lists/x.txt"]);
	});

	test("exclude leaves out maps and assets", async () => {
		const published = new Map([
			...options.published,
			["mode-x", [entry("maps/x_b.bsp"), entry("maps/x_c.bsp")]],
		] as const);
		const build = await buildModeFiles(MODE, {
			...options,
			exclude: EXCLUDE_RE,
			published,
		});
		expect(paths(build.maps)).toEqual([]);
		expect(paths(build.keptMaps)).toEqual(["maps/x_c.bsp"]);
		expect(paths(build.assets)).toEqual([
			"models/Boss/a.mdl",
			"models/Boss/a.vvd",
		]);
	});

	test("a folder in leaveOut is not built, kept or reported", async () => {
		const mode: ModePack = {
			...MODE,
			keepPublished: true,
			leaveOut: ["models/boss/", "sound/none.wav"],
		};
		const build = await buildModeFiles(mode, {
			...options,
			published: new Map([
				...options.published,
				["mode-x", [entry("models/BOSS/old.mdl"), entry("models/old.mdl")]],
			] as const),
		});
		expect(paths(build.assets)).toEqual(["sound/x/extra.wav"]);
		expect(paths(build.keptAssets)).toEqual(["models/old.mdl"]);
		expect(build.missing).toEqual([]);
	});

	test("a map in leaveOutMaps is not built and not kept", async () => {
		const published = new Map([
			...options.published,
			["mode-x", [entry("maps/x_b.bsp"), entry("maps/x_c.bsp")]],
		] as const);
		const build = await buildModeFiles(
			{ ...MODE, leaveOutMaps: ["x_one", "X_b"] },
			{ ...options, published }
		);
		expect(build.maps).toEqual([]);
		expect(paths(build.keptMaps)).toEqual(["maps/x_c.bsp"]);
	});

	test("fails without maps or the file list of a pack it leaves out", async () => {
		await expect(
			buildModeFiles({ ...MODE, mapPrefixes: ["z_"] }, options)
		).rejects.toThrow("no maps");
		await expect(
			buildModeFiles(MODE, { ...options, published: new Map() })
		).rejects.toThrow("core");
	});

	test("reads manifests from the API and from --out", async () => {
		const path = join(dir, "packs.json");
		const core = { files: [entry("sound/core.wav")], key: "core" };
		await writeFile(path, JSON.stringify(core));
		expect([...(await readManifestFile(path)).keys()]).toEqual(["core"]);
		await writeFile(path, JSON.stringify([core, { ...core, key: "b" }]));
		expect([...(await readManifestFile(path)).keys()]).toEqual(["core", "b"]);
		await writeFile(path, "{}");
		await expect(readManifestFile(path)).rejects.toThrow("manifest");
	});
});
