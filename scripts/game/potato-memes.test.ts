// Potato's Memes vs Machines missions (titantf/titan#962): the GPL-3.0 pack
// folder setup-potato-memes.sh installs as tf/custom/potato-memes. Source pins.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { readPulled } from "./gen-missions";

const GAME = join(import.meta.dir, "..", "..", "game");
const read = (rel: string) =>
	readFileSync(join(GAME, rel), "utf8").replaceAll("\r\n", "\n");
const FOLDER = "custom/mvm/potato-memes";
const POPS = `${FOLDER}/scripts/population`;
const BASE_LINE = /^\s*#base\s+"?(?<base>[^"\s]+)/gimu;
const STOCK_BASES = [
	"robot_standard.pop",
	"robot_giant.pop",
	"robot_gatebot.pop",
];
const SOURCE =
	"https://github.com/potato-tf/MemesAssets/tree/2ae979c3a537f72d52f7e1a712604991dc79f3fb";

// A CustomUpgradesFile line that is not commented out.
const UPGRADES_LINE = /^[ \t]*CustomUpgradesFile[ \t]+"?(?<file>[^"\s]+)/gimu;
// A list the mission switches to while it runs, named by its whole path.
const UPGRADES_PATH =
	/^(?![ \t]*\/\/).*?scripts\/items\/(?<file>[\w.-]+\.txt)/gimu;
const BLOB_SHA = /^[0-9a-f]{40}$/u;
const ROW_SOURCE =
	/^(titan|release:content-\d{8}[a-z]?-[a-z0-9-]+|potato-tf\/\w+@[0-9a-f]{40})$/u;
const ROW_PATH =
	/^(maps|materials|models|sound|particles|scripts)\/[\w./()-]+$/u;
const gitBlob = (data: Buffer) =>
	createHash("sha1").update(`blob ${data.length}\0`).update(data).digest("hex");
// content.txt (#962 batch 2): <map> <blob> <bytes> <source> <path>, tab separated.
const content = read(`${FOLDER}/content.txt`)
	.split("\n")
	.filter((line) => line !== "" && !line.startsWith("#"))
	.map((line) => {
		const [map, sha, size, source, path] = line.split("\t");
		return { map, sha, size: Number(size), source, path };
	});

const files = readdirSync(join(GAME, POPS));
/** The upgrade lists a popfile names, as paths below tf/. */
const upgradeLists = (name: string) =>
	[UPGRADES_LINE, UPGRADES_PATH].flatMap((line) =>
		[...read(`${POPS}/${name}`).matchAll(line)].map(
			(match) => `scripts/items/${match.groups?.file ?? ""}`
		)
	);
const missions = files.filter((name) => name.startsWith("mvm_"));
const rotation = read("server/rotations/mvm.txt")
	.split("\n")
	.map((line) => line.split("//")[0].trim())
	.filter(Boolean);

describe("Memes vs Machines missions (#962)", () => {
	test("setup-missions.sh sources the installer, which fills tf/custom/potato-memes", () => {
		expect(read("server/setup-missions.sh")).toContain(
			'. "$G/server/setup-potato-memes.sh"'
		);
		const install = read("server/setup-potato-memes.sh");
		expect(install).toContain("potato_dst=$TF/custom/potato-memes");
		expect(install).toContain(
			'tf2_install "$potato_src"/scripts/population/*.pop "$potato_dst/scripts/population/"'
		);
		expect(install).toContain(
			'tf2_install "$potato_src/LICENSE" "$potato_src/README.md" "$potato_dst/"'
		);
	});

	test("the pack's GPL-3.0 licence and a source link go with the files", () => {
		expect(read(`${FOLDER}/LICENSE`)).toContain(
			"GNU GENERAL PUBLIC LICENSE\n                       Version 3, 29 June 2007"
		);
		expect(read(`${FOLDER}/README.md`)).toContain(SOURCE);
	});

	test("every mission is credited, in play and on a map of the rotation", () => {
		const readme = read(`${FOLDER}/README.md`);
		const pulled = readPulled(read("custom/mvm/missions-pulled.txt"));
		expect(missions.length).toBeGreaterThan(0);
		for (const name of missions) {
			const pop = name.slice(0, -".pop".length);
			expect(pulled.has(pop.toLowerCase())).toBe(false);
			const map = rotation.find((m) => pop.startsWith(`${m}_`));
			expect(map).toBeDefined();
			expect(readme).toContain(`\`${map}\``);
		}
	});

	test("popfiles #base only stock templates or the pack's renamed ones", () => {
		for (const name of files) {
			expect(name).not.toBe("robot_giant.pop");
			for (const match of read(`${POPS}/${name}`).matchAll(BASE_LINE)) {
				const base = match.groups?.base ?? "";
				expect(
					STOCK_BASES.includes(base) ||
						(base.endsWith("_potato.pop") && files.includes(base))
				).toBe(true);
			}
			// An upgrade list a mission names is a file of the folder (scripts/items), listed in content.txt.
			for (const file of upgradeLists(name)) {
				expect(existsSync(join(GAME, FOLDER, file))).toBe(true);
				expect(content.some((row) => row.path === file)).toBe(true);
			}
		}
	});

	test("a list a mission switches to while it runs counts too (#4140)", () => {
		expect(
			new Set(upgradeLists("mvm_skangus_rc9_int_collateral_damage.pop"))
		).toEqual(
			new Set([
				"scripts/items/mvm_upgrades_stinky.txt",
				"scripts/items/mvm_upgrades_stinky_3.txt",
			])
		);
	});

	test("content.txt: every file pinned by its blob hash, the folder's own ones match", () => {
		expect(content.length).toBeGreaterThan(1000);
		for (const row of content) {
			expect(row.sha).toMatch(BLOB_SHA);
			expect(row.size).toBeGreaterThan(0);
			expect(row.source).toMatch(ROW_SOURCE);
			expect(row.path).toMatch(ROW_PATH);
			expect(row.path).not.toContain("..");
			if (row.source === "titan") {
				// Git checks text files out as LF (.gitattributes), as content.txt hashed them.
				const data = readFileSync(join(GAME, FOLDER, row.path));
				expect(gitBlob(data)).toBe(row.sha);
				expect(data.length).toBe(row.size);
			}
		}
	});

	test("its map's files reach players on that map only (map-downloads.smx)", () => {
		const setup = read("server/setup.sh");
		expect(setup).toContain(
			"[[ $TITAN_GAMEMODES == mvm ]] && own+=(map-downloads)"
		);
		const install = read("server/setup-potato-memes.sh");
		expect(install).toContain('tf2_write "$SM/configs/map-downloads.txt" 644');
		expect(install).toContain('"https://zeus.titan.tf/tf/$p.bz2"');
		const plugin = read("server/plugins/map-downloads.sp");
		expect(plugin).toContain('#define LIST_PATH "configs/map-downloads.txt"');
		expect(plugin).toContain("AddFileToDownloadsTable(path)");
		// #2372: the wall texture episode 10's map file lacks is sent too.
		expect(plugin).toContain('StrContains(path, "materials/ma/", false) != 0');
		for (const ext of ["vmt", "vtf"]) {
			const path = `materials/ma/premium_tutorial.${ext}`;
			expect(
				content.filter((row) => row.path === path).map((row) => row.map)
			).toEqual(["mvm_ma_ep10_3_v4"]);
		}
		// #4696: files a map itself names and lacks are marked for the plugin, models with all their parts.
		expect(install).toContain('($4 ~ /-mvm-map-files$/ ? "map\\t" : "") $5');
		expect(plugin).toContain('StrContains(line[tab], "\\tmap\\t") == 0');
		const own = content.filter((row) => row.source.endsWith("-mvm-map-files"));
		const paths = new Set(own.map((row) => row.path));
		expect(own.length).toBeGreaterThan(0);
		for (const { path } of own.filter((row) => row.path.endsWith(".mdl"))) {
			for (const part of [".vvd", ".dx90.vtx", ".phy"]) {
				expect(paths.has(path.replace(".mdl", part))).toBe(true);
			}
		}
		// #2406: episode 10b's ambient sounds, the same file the servers get from custom/mvm/scripts.
		const ambience = "scripts/soundscapes_mvm_ma_ep10b_3_v3.txt";
		expect(
			content
				.filter((row) => row.path === ambience)
				.map((row) => [row.map, row.sha])
		).toEqual([
			[
				"mvm_ma_ep10b_3_v3",
				gitBlob(readFileSync(join(GAME, "custom/mvm", ambience))),
			],
		]);
		// A mission's upgrade list is listed for its own map, so its players get it.
		for (const name of missions) {
			const map = rotation.find((m) => name.startsWith(`${m}_`)) ?? "";
			for (const file of upgradeLists(name)) {
				expect({
					name,
					listed: content.some((row) => row.map === map && row.path === file),
				}).toEqual({ name, listed: true });
			}
		}
	});
});
