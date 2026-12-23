// MvM challenge packs (titantf/titan#934 Machine Attacks, #950 30 Waves): the
// files of titan-mvm-challenges in game/custom/mvm/challenges against the
// catalogue in game-contract, both ways, and how setup.sh installs them.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
	MVM_CHALLENGE_PACKS,
	type MvmChallengePack,
} from "../../packages/game-contract/src";
import { kvBlock, kvString, parseKeyValues } from "./keyvalues";
import { PLUGIN_SECTIONS } from "./plugin-sections";

const GAME = join(import.meta.dir, "..", "..", "game");
const FOLDER = "custom/mvm/challenges";
const KEY = /^[a-z0-9_]{1,48}$/u;
const read = (rel: string) =>
	readFileSync(join(GAME, rel), "utf8").replaceAll("\r\n", "\n");

interface ConfigFile {
	challenges: [string, Record<string, unknown>][];
	file: string;
	include?: string;
	mission: string;
	pack: string;
}

const configs: ConfigFile[] = readdirSync(join(GAME, FOLDER))
	.filter((name) => name.endsWith(".cfg"))
	.map((file) => {
		const root = kvBlock(
			parseKeyValues(read(`${FOLDER}/${file}`)),
			"challenges"
		);
		const challenges = Object.entries(root).filter(
			([key, value]) => typeof value === "object" && key !== "sword"
		) as [string, Record<string, unknown>][];
		return {
			challenges,
			file: file.slice(0, -".cfg".length),
			include: kvString(root, "include"),
			mission: kvString(root, "mission") ?? "",
			pack: kvString(root, "pack") ?? "",
		};
	});
const included = new Set(
	configs.flatMap((c) => (c.include ? [c.include] : []))
);

const missionOf = (pack: string, mission: string) =>
	(MVM_CHALLENGE_PACKS as Record<string, MvmChallengePack>)[pack]?.missions[
		mission
	];

describe("titan-mvm-challenges (#934, #950)", () => {
	test("is built and documented like the other titan plugins", () => {
		expect(read("plugins.txt").split("\n")).toContain(
			"titan-mvm-challenges.sp"
		);
		expect(PLUGIN_SECTIONS["titan-mvm-challenges"]).toBeDefined();
	});

	test("setup.sh installs the files on the MvM server and replaces the folder as a whole", () => {
		expect(read("server/setup.sh")).toContain(
			'[[ $TITAN_GAMEMODES == mvm ]] && . "$G/server/setup-mvm-challenges.sh"'
		);
		const install = read("server/setup-mvm-challenges.sh");
		expect(install).toContain('for f in "$G"/custom/mvm/challenges/*.cfg; do');
		expect(install).toContain(
			'as_tf2 mv -T "$SM/configs/mvm-challenges.new" "$SM/configs/mvm-challenges"'
		);
		expect(
			read("tf/addons/sourcemod/scripting/titan-mvm-challenges/config.sp")
		).toContain('#define MVMC_DIR "configs/mvm-challenges"');
	});

	test("every file names a catalogue mission, and every map file is that mission's map", () => {
		for (const c of configs) {
			const mission = missionOf(c.pack, c.mission);
			expect(mission, `${c.file}: ${c.pack}/${c.mission}`).toBeDefined();
			if (c.include) {
				expect(
					included.has(c.file) || configs.some((o) => o.file === c.include)
				).toBe(true);
			}
			if (!included.has(c.file)) {
				expect(
					mission?.maps.some((prefix) => c.file.startsWith(prefix)),
					`${c.file} is not a map of ${c.mission}`
				).toBe(true);
			}
		}
	});

	test("every challenge in a file is in the catalogue with the same name, win and normal flag", () => {
		for (const c of configs) {
			const mission = missionOf(c.pack, c.mission);
			for (const [id, block] of c.challenges) {
				expect(KEY.test(id), `${c.file}: ${id}`).toBe(true);
				const def = mission?.challenges[id];
				expect(def, `${c.file}: ${id}`).toBeDefined();
				expect(
					def?.auto,
					`${c.file}: ${id} is awarded by the server`
				).toBeFalsy();
				expect(block.name, `${c.file}: ${id}`).toBe(def?.name);
				expect(block.win === "1", `${c.file}: ${id} win`).toBe(
					Boolean(def?.win)
				);
				expect(block.normal === "1", `${c.file}: ${id} normal`).toBe(
					Boolean(def?.normal)
				);
			}
		}
	});

	test("every catalogue challenge the plugin reports has a file that defines it", () => {
		for (const [pack, { missions }] of Object.entries(
			MVM_CHALLENGE_PACKS as Record<string, MvmChallengePack>
		)) {
			expect(KEY.test(pack)).toBe(true);
			for (const [id, mission] of Object.entries(missions)) {
				expect(KEY.test(id)).toBe(true);
				const files = configs.filter(
					(c) => c.pack === pack && c.mission === id
				);
				expect(files.length, `${pack}/${id} has no file`).toBeGreaterThan(0);
				for (const [challenge, def] of Object.entries(mission.challenges)) {
					if (def.auto) {
						continue;
					}
					for (const file of files) {
						expect(
							file.challenges.some(([cid]) => cid === challenge),
							`${file.file}: missing ${challenge}`
						).toBe(true);
					}
				}
				expect(
					Object.values(mission.challenges).filter((def) => def.win).length,
					`${pack}/${id} W challenges`
				).toBeLessThanOrEqual(1);
			}
		}
	});

	test("every Machine Attacks map in the MvM rotation has a file", () => {
		const maps = read("server/rotations/mvm.txt")
			.split("\n")
			.map((line) => line.split("//")[0].trim())
			.filter((map) => map.startsWith("mvm_ma_"));
		expect(maps.length).toBeGreaterThan(0);
		const files = new Set(configs.map((c) => c.file));
		for (const map of maps) {
			expect(files.has(map), map).toBe(true);
		}
	});

	test("the ep1 file configures the sword pickup", () => {
		const ep1 = kvBlock(
			parseKeyValues(read(`${FOLDER}/mvm_ma_ep1_3_v4.cfg`)),
			"challenges"
		);
		const sword = kvBlock(ep1, "sword");
		expect(kvString(sword, "anchor")).toBeTruthy();
		expect(kvString(sword, "boss")).toBeTruthy();
	});
});
