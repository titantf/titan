import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import {
	isLockedPlugin,
	LOCKED_PLUGINS,
	lockedReason,
} from "./plugin-upload-locks";
import { placeUpload, uploadPathProblem } from "./plugin-upload-paths";

const FOLDERS_RE = /^.*\//;
const LIST_RE = /: \{([^}]*)\}/g;
const QUOTED_RE = /"([^"]+)"/g;

const repo = (path: string) =>
	readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");

describe("placeUpload", () => {
	test("puts each file in its folder", () => {
		expect(placeUpload("rocket.smx").path).toBe("plugins/rocket.smx");
		expect(placeUpload("my-set/disabled/Rocket.SMX").path).toBe(
			"plugins/Rocket.smx"
		);
		expect(placeUpload("rocket.phrases.txt").path).toBe(
			"translations/rocket.phrases.txt"
		);
		expect(
			placeUpload("set/addons/sourcemod/translations/de/rocket.phrases.txt")
				.path
		).toBe("translations/de/rocket.phrases.txt");
		expect(placeUpload("rocket.txt", '// v1\n"Games"\n{').path).toBe(
			"gamedata/rocket.txt"
		);
		expect(placeUpload("rocket.txt", '"Rockets" {').path).toBe(
			"configs/rocket.txt"
		);
		expect(placeUpload("set/data/rocket/list.json").path).toBe(
			"data/rocket/list.json"
		);
	});

	test("leaves source code out without failing the upload", () => {
		for (const raw of ["scripting/rocket.sp", "README.md", "a/LICENSE"]) {
			const place = placeUpload(raw);
			expect(place.path).toBeNull();
			expect(place.problem).toBeNull();
			expect(place.skipped).toBeTruthy();
		}
	});

	test("refuses every way out of the folder", () => {
		for (const raw of [
			"../rocket.smx",
			"plugins/../../rocket.smx",
			"/etc/rocket.smx",
			"configs/../../../cfg/server.cfg",
			"configs\\..\\rocket.cfg",
			"configs//rocket.cfg",
			"configs/./rocket.cfg",
			"configs/.hidden.cfg",
			"configs/rock et.cfg",
			"configs/rocket.cfg\u0000.smx",
			"C:/rocket.cfg",
		]) {
			const place = placeUpload(raw);
			expect(place.path).toBeNull();
			expect(place.problem).toBeTruthy();
		}
	});

	test("refuses other file types", () => {
		for (const raw of [
			"rocket.so",
			"rocket.dll",
			"rocket.zip",
			"data/rocket.sq3",
			"gamedata/rocket.cfg",
			"plugins/rocket.txt",
			"configs/rocket",
		]) {
			expect(placeUpload(raw).problem).toBeTruthy();
		}
	});
});

describe("uploadPathProblem", () => {
	test("needs a known folder and a flat plugins folder", () => {
		expect(uploadPathProblem("plugins/rocket.smx")).toBeNull();
		expect(uploadPathProblem("plugins/disabled/rocket.smx")).toBeTruthy();
		expect(uploadPathProblem("extensions/rocket.txt")).toBeTruthy();
		expect(uploadPathProblem("rocket.smx")).toBeTruthy();
		expect(uploadPathProblem(`configs/${"a".repeat(97)}.cfg`)).toBeTruthy();
	});

	test("refuses files with keys", () => {
		expect(uploadPathProblem("configs/rocket/api.cfg")).toBeTruthy();
		expect(uploadPathProblem("configs/rocket-token.txt")).toBeTruthy();
	});
});

describe("locks", () => {
	test("Titan's and SourceMod's files are locked in any case", () => {
		for (const path of [
			"plugins/titan-api.smx",
			"plugins/TITAN.smx",
			"plugins/RockTheVote.smx",
			"plugins/umc-core.smx",
			"gamedata/sdktools.games/game.tf.txt",
			"gamedata/titan-episodes.txt",
			"translations/de/common.phrases.txt",
			"configs/titan/api.cfg",
			"configs/admins_simple.ini",
			"configs/x10.default.txt",
			"configs/x1000.pvp.txt",
			"configs/sb_weapons.cfg",
			"gamedata/custom/rocket.txt",
			"data/sqlite/x.txt",
		]) {
			expect(lockedReason(path)).toBeTruthy();
		}
		expect(lockedReason("plugins/rocket.smx")).toBeNull();
		expect(lockedReason("gamedata/rocket.txt")).toBeNull();
	});

	test("the list holds every plugin the release tools manage", () => {
		const github = repo("game/server/plugin_github.py");
		const start = github.indexOf("\nREPOS = {");
		const block = github.slice(start, github.indexOf("\n}", start));
		const managed = [...block.matchAll(LIST_RE)].flatMap(([, list = ""]) =>
			[...list.matchAll(QUOTED_RE)].map(([, name = ""]) => name)
		);
		expect(managed.length).toBeGreaterThan(40);
		const stock = JSON.parse(repo("game/vendor/stock-plugins.json")) as {
			keep: string[];
		};
		const vendored = JSON.parse(repo("game/vendor/plugins.json")) as {
			plugins: { path: string }[];
		};
		const names = [
			...managed,
			...stock.keep,
			...vendored.plugins.map(({ path }) => path.replace(FOLDERS_RE, "")),
		].filter((name) => !isLockedPlugin(name));
		expect(names).toEqual([]);
		expect(LOCKED_PLUGINS.size).toBeGreaterThan(80);
	});
});
