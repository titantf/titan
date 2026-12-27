// Map packs that follow the servers' map list.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { buildModeFiles, type ModeBuildOptions } from "./mode-build";
import { type ModePack, selectModePacks } from "./mode-packs";
import { parseRotation, readRotationMaps } from "./mode-rotation";

const GAME = resolve(import.meta.dir, "../../../../../game");
const GONE_RE = /x_gone/u;
const MVM_RE = /^mvm_/u;
const CYCLE: ModePack = {
	configs: [],
	description: "",
	excludePacks: ["core", "maps-other"],
	key: "maps-x",
	leaveOutMaps: ["x_stock"],
	mapConfigs: [],
	mapPrefixes: ["x_"],
	name: "X",
	plugins: [],
};
const MODE: ModePack = { ...CYCLE, rotation: "rotations/x.txt" };
const entry = (path: string) => ({
	path,
	sha256: "0".repeat(64),
	size: 1,
	url: `https://cdn.example.com/${path}`,
});
const paths = (files: readonly { path: string }[]) =>
	files.map(({ path }) => path);

test("reads one map a line, without comments and repeats", () => {
	expect(
		parseRotation("// all maps\r\nx_one\r\n\r\nX_two // new\nx_one\ncp_a\n")
	).toEqual(["x_one", "x_two", "cp_a"]);
});

test("the Mann vs Machine maps follow the servers' rotation", async () => {
	const [mode] = selectModePacks("maps-mvm");
	const maps =
		(await readRotationMaps(mode as ModePack, GAME, new Set())) ?? [];
	expect(maps.length).toBeGreaterThan(100);
	expect(maps.filter((name) => !MVM_RE.test(name))).toEqual([]);
	expect(maps).not.toContain("mvm_decoy");
	const [first = ""] = maps;
	const rest = await readRotationMaps(
		mode as ModePack,
		GAME,
		new Set([`maps/${first}.bsp`])
	);
	expect(rest).toEqual(maps.slice(1));
});

test("a pack without a rotation has no list to follow", async () => {
	expect(await readRotationMaps(CYCLE, GAME, new Set())).toBeNull();
	await expect(readRotationMaps(MODE, undefined, new Set())).rejects.toThrow(
		"maps-x"
	);
});

describe("a pack with a rotation", () => {
	let dir: string;
	let options: ModeBuildOptions;

	beforeAll(async () => {
		dir = await mkdtemp(join(tmpdir(), "mode-rotation-"));
		const files = {
			"game/rotations/x.txt":
				"x_stock\nx_new\nx_live\nx_other\nx_gone\ncp_plain\n",
			"root/maps/x_new.bsp": "map",
			"root/maps/x_unused.bsp": "map",
		};
		await Promise.all(
			Object.entries(files).map(async ([path, data]) => {
				await mkdir(dirname(join(dir, path)), { recursive: true });
				await writeFile(join(dir, path), data);
			})
		);
		options = {
			baseUrl: "https://cdn.example.com/maps-x",
			game: join(dir, "game"),
			mapConfigs: dir,
			published: new Map([
				["core", []],
				["maps-other", [entry("maps/x_other.bsp")]],
				["maps-x", [entry("maps/x_live.bsp"), entry("maps/x_old.bsp")]],
			]),
			root: join(dir, "root"),
			sourcemod: dir,
			stock: new Set(),
		};
	});
	afterAll(() => rm(dir, { force: true, recursive: true }));

	test("holds the maps in play, drops the others and names those it lacks", async () => {
		const build = await buildModeFiles(MODE, options);
		expect(paths(build.maps)).toEqual(["maps/x_new.bsp"]);
		expect(paths(build.keptMaps)).toEqual(["maps/x_live.bsp"]);
		expect(build.missing).toEqual([
			{ from: "game/rotations/x.txt", path: "maps/x_gone.bsp" },
		]);
	});

	test("says nothing about a map that this run leaves out", async () => {
		const build = await buildModeFiles(MODE, { ...options, exclude: GONE_RE });
		expect(build.missing).toEqual([]);
	});
});
