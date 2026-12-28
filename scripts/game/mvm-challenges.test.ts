// MvM challenge packs (titantf/titan#934 Machine Attacks, #950 30 Waves, #1856
// Hellburg): the files of titan-mvm-challenges in game/custom/mvm/challenges
// against the catalogue in game-contract, both ways, how setup.sh installs
// them, and the Hellburg and 30 Waves goals against the mission files.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

import {
	MVM_CHALLENGE_PACKS,
	type MvmChallengePack,
} from "../../packages/game-contract/src";
import { kvBlock, kvString, parseKeyValues } from "./keyvalues";
import { PLUGIN_SECTIONS } from "./plugin-sections";

const STAR_IN_CLASS = /^[^:]*\*[^:]*:/u;
const NAMED_BREAKABLE = /^func_breakable:[^*#][^#]*#.*\.OnBreak$/u;
const AREA_BOX = /^-?\d+(?: -?\d+){5}$/u;
/** A row of s_sEpisodeSecrets: `"<episode> <class> <name or #hammer id> <output>"`. */
const SECRET_ENDING = /^\t"(\w+) (\w+) (#?\w+) (On\w+)",?$/gmu;
const SPOT_WORDS = /^(?:-?\d+ ){3}.{1,63}$/u;

const GAME = join(import.meta.dir, "..", "..", "game");
const FOLDER = "custom/mvm/challenges";
const SCRIPTING = "tf/addons/sourcemod/scripting";
const KEY = /^[a-z0-9_]{1,48}$/u;
const read = (rel: string) =>
	readFileSync(join(GAME, rel), "utf8").replaceAll("\r\n", "\n");

interface ConfigFile {
	challenges: [string, Record<string, unknown>][];
	file: string;
	include?: string;
	mission: string;
	pack: string;
	popfile?: string;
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
			popfile: kvString(root, "popfile"),
		};
	});
const included = new Set(
	configs.flatMap((c) => (c.include ? [c.include] : []))
);

/** A file's goals with those of its include, when that is the same mission's. */
const goalsOf = (c: ConfigFile) => [
	...c.challenges,
	...configs
		.filter((o) => o.file === c.include && o.mission === c.mission)
		.flatMap((o) => o.challenges),
];

const missionOf = (pack: string, mission: string) =>
	(MVM_CHALLENGE_PACKS as Record<string, MvmChallengePack>)[pack]?.missions[
		mission
	];

/** Packs whose texts are the same in game and on the website. */
const SAME_TEXT = new Set(["hellburg", "ma"]);
/** Hellburg has two: the win, and the win without a lost wave (#1856). */
const MAX_WINS: Record<string, number> = { hellburg: 2 };

describe("titan-mvm-challenges (#934, #950, #1856)", () => {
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

	// The plugin starts only the goals with a popfile again when the mission changes.
	test("a map with more than one mission has a popfile (#3344)", () => {
		const missions: Record<string, string> = JSON.parse(
			read("../apps/server/src/services/servers/map-pools/missions.json")
		);
		const shared = configs.filter((c) => missions[c.file]?.includes(";"));
		expect(shared.length).toBeGreaterThan(0);
		for (const c of shared) {
			expect(c.popfile, c.file).toBeTruthy();
		}
	});

	// A map with no mission in play is out of the rotation, so nobody sees its goals.
	test("a map in play has the mission its goals count on (#4456)", () => {
		const missions: Record<string, string> = JSON.parse(
			read("../apps/server/src/services/servers/map-pools/missions.json")
		);
		const bound = configs.filter((c) => c.popfile && missions[c.file]);
		expect(bound.length).toBeGreaterThan(0);
		for (const c of bound) {
			const names = (missions[c.file] ?? "")
				.split("; ")
				.map((row) => row.split("|")[0] ?? "");
			const glob = new Glob(c.popfile ?? "");
			expect(
				names.some((name) => glob.match(name)),
				`${c.file}: ${c.popfile}`
			).toBe(true);
		}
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

	test("a Machine Attacks or Hellburg challenge reads the same in game and on the website, and fits the plugin", () => {
		for (const c of configs.filter(({ pack }) => SAME_TEXT.has(pack))) {
			for (const [id, block] of c.challenges) {
				const desc = String(block.desc ?? "");
				expect(desc, `${c.file}: ${id}`).toBe(
					missionOf(c.pack, c.mission)?.challenges[id]?.desc ?? ""
				);
				// Challenge.desc in globals.sp: 160 bytes with the end mark.
				expect(Buffer.byteLength(desc), `${c.file}: ${id}`).toBeLessThan(160);
			}
		}
	});

	test("every goal names something the game can report (#1741)", () => {
		for (const c of configs) {
			for (const [id, block] of c.challenges) {
				const where = `${c.file}: ${id}`;
				const signals = ["start", "goal", "fail", "skip", "need"].flatMap(
					(key) => String(block[key] ?? "").split("|")
				);
				for (const signal of signals) {
					// The plugin hooks outputs by class.
					expect(signal, where).not.toMatch(STAR_IN_CLASS);
					// A breakable loses its name before it sends OnBreak.
					expect(signal, where).not.toMatch(NAMED_BREAKABLE);
				}
				if (block.area !== undefined) {
					expect(block.everyone, where).toBe("1");
					expect(block.area, where).toMatch(AREA_BOX);
				}
				if (block.spot !== undefined) {
					const spots = String(block.spot).split("|");
					expect(spots.length, where).toBeLessThanOrEqual(4);
					for (const spot of spots) {
						expect(spot, where).toMatch(SPOT_WORDS);
					}
				}
			}
		}
	});

	// titan-mvm holds the list of the maps' secret endings, which are no finished mission.
	test("a secret ending wins no hard goal for finishing the map (#1789)", () => {
		const table = read(`${SCRIPTING}/titan-mvm/episode-pure.sp`);
		const secrets = [...table.matchAll(SECRET_ENDING)];
		expect(secrets).toHaveLength(15);
		for (const [, episode, cls, name, output] of secrets) {
			const config = configs.find((c) =>
				c.file.startsWith(`mvm_ma_ep${episode}_`)
			);
			expect(config, `episode ${episode}`).toBeDefined();
			const entity = name?.startsWith("#")
				? `${cls}:*${name}.`
				: `${cls}:${name}#`;
			for (const [id, block] of config?.challenges ?? []) {
				if (block.goal !== "finish" || block.normal === "1") {
					continue;
				}
				const fails = String(block.fail ?? "").split("|");
				expect(
					fails.some(
						(signal) =>
							signal.startsWith(entity) && signal.endsWith(`.${output}`)
					),
					`${config?.file}: ${id}`
				).toBe(true);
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
							goalsOf(file).some(([cid]) => cid === challenge),
							`${file.file}: missing ${challenge}`
						).toBe(true);
					}
				}
				expect(
					Object.values(mission.challenges).filter((def) => def.win).length,
					`${pack}/${id} W challenges`
				).toBeLessThanOrEqual(MAX_WINS[pack] ?? 1);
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

const HELLBURG = "mvm_hellburg_nor_default";
const COMMENT = /\/\/[^\n]*/gu;
const GROUP = /^[ \t]*WaveSpawn[ \t]*$/mu;
const WAVE = /^[ \t]*Wave[ \t]*$/gmu;
const TOTAL = /^[ \t]*TotalCount[ \t]+(\d+)/mu;
const TANK = /^[ \t]*Tank[ \t]*$/mu;
const BOT = /^[ \t]*TFBot[ \t]*$/gmu;
const GIANT =
	/^[ \t]*(?:Attributes[ \t]+"?MiniBoss|Template[ \t]+"?T_TFBot_Giant_)/gimu;
const NAME = /^[ \t]*Name[ \t]+"([^"\n]+)"[ \t]*$/gmu;

describe("the Hellburg goals against the mission file (#1856)", () => {
	const pop = read(`custom/mvm/population-community/${HELLBURG}.pop`).replace(
		COMMENT,
		""
	);
	const groups = pop.split(GROUP).slice(1);
	const goals = configs.find((c) => c.file === "mvm_hellburg")?.challenges;
	const goal = (id: string) => {
		const block = goals?.find(([key]) => key === id)?.[1];
		if (!block) {
			throw new Error(`no goal ${id}`);
		}
		return block;
	};
	/** How many robots or tanks the groups `keep` picks send in one try. */
	const sent = (keep: (group: string) => boolean) =>
		groups
			.filter(keep)
			.reduce((sum, group) => sum + Number(TOTAL.exec(group)?.[1]), 0);
	const isTank = (group: string) => TANK.test(group);
	const isGiant = (group: string) => {
		const bots = group.match(BOT)?.length ?? 0;
		return bots > 0 && group.match(GIANT)?.length === bots;
	};

	test("they count on this mission only", () => {
		const root = kvBlock(
			parseKeyValues(read(`${FOLDER}/mvm_hellburg.cfg`)),
			"challenges"
		);
		expect(kvString(root, "popfile")).toBe(`*${HELLBURG}*`);
		expect(HELLBURG).toContain(
			missionOf("hellburg", "nor_default")?.popfile ?? "no popfile"
		);
	});

	test("every robot they name is in the mission, spelled the same", () => {
		const robots = new Set([...pop.matchAll(NAME)].map((m) => m[1]));
		const named = (goals ?? []).flatMap(([, block]) =>
			String(block.robot ?? "*")
				.split("|")
				.filter((name) => name !== "*")
		);
		expect(named).toHaveLength(7);
		for (const name of named) {
			expect(robots.has(name), name).toBe(true);
		}
		for (const id of ["fallen_kings", "godkiller"]) {
			const { count, robot } = goal(id);
			expect(Number(count), id).toBe(String(robot).split("|").length);
		}
	});

	test("its one wave sends enough robots, giants and tanks for each count", () => {
		expect(pop.match(WAVE)).toHaveLength(1);
		expect(sent((group) => !isTank(group))).toBe(1239);
		expect(sent(isGiant)).toBe(786);
		expect(sent(isTank)).toBe(33);
		expect(Number(goal("welcome").count)).toBeLessThan(1239);
		expect(Number(goal("giants_of_the_pit").count)).toBeLessThan(786);
		expect(Number(goal("tank_graveyard").count)).toBeLessThan(33);
	});
});

describe("the 30 Waves milestones against the mission files (#2443, #2444)", () => {
	const MILESTONES = "wave30-milestones";
	const POPFILES = "custom/mvm/population-community";
	const rotation = new Set(
		read("server/rotations/mvm.txt")
			.split("\n")
			.map((line) => line.split("//")[0].trim())
	);
	const pulled = new Set(
		read("custom/mvm/missions-pulled.txt")
			.split("\n")
			.map((line) => line.split("//")[0].trim())
	);
	/** The 30 Waves missions in play: `mvm_<map>_<nor|adv...>_<name>` in the rotation. */
	const missions = readdirSync(join(GAME, POPFILES))
		.map((file) => file.slice(0, -".pop".length))
		.filter((name) => name.includes("30wave") && !pulled.has(name))
		.map((name) => ({
			map: [...rotation].find((map) => map && name.startsWith(`${map}_`)),
			name,
		}))
		.filter(({ map }) => map !== undefined)
		.map(({ map, name }) => {
			const pop = read(`${POPFILES}/${name}.pop`).replace(COMMENT, "");
			return {
				map: String(map),
				name,
				giants: pop
					.split(GROUP)
					.slice(1)
					.reduce((sum, group) => {
						// A group picks its robots at random, so this is the usual number.
						const bots = group.match(BOT)?.length ?? 0;
						const giants = group.match(GIANT)?.length ?? 0;
						const total = Number(TOTAL.exec(group)?.[1] ?? 0);
						return bots > 0 ? sum + (total * giants) / bots : sum;
					}, 0),
				robots: [...pop.matchAll(NAME)].map((m) => m[1].toLowerCase()),
				waves: pop.match(WAVE)?.length ?? 0,
			};
		});
	const goals = configs.find((c) => c.file === MILESTONES)?.challenges ?? [];

	test("every one in the rotation has a file with the milestones", () => {
		expect(missions.length).toBeGreaterThan(0);
		for (const { map, name } of missions) {
			expect(configs.find((c) => c.file === map)?.include, name).toBe(
				MILESTONES
			);
		}
	});

	test("each robot is on a mission by its name", () => {
		const kills = goals.filter(([id]) => id.startsWith("kill_"));
		expect(kills).toHaveLength(3);
		for (const [id, block] of kills) {
			const part = String(block.robot).replaceAll("*", "").toLowerCase();
			expect(part.length, id).toBeGreaterThan(0);
			expect(
				missions.some(({ robots }) => robots.some((r) => r.includes(part))),
				id
			).toBe(true);
		}
	});

	test("every Adventure mission has the giants Giant Hunter asks for (#3760)", () => {
		const adventures = missions.filter(({ map }) => map.includes("30wave_ep"));
		expect(adventures.length).toBeGreaterThan(0);
		for (const { giants, map, name, robots } of adventures) {
			const [id, goal] =
				configs
					.find((c) => c.file === map)
					?.challenges.find(([key]) => key === "giant_hunter") ?? [];
			expect(id, name).toBe("giant_hunter");
			expect(giants, name).toBeGreaterThanOrEqual(Number(goal?.count));
			for (const robot of goal?.robot ? String(goal.robot).split("|") : []) {
				expect(robots, name).toContain(robot.toLowerCase());
			}
		}
	});

	test("On Titan's Giant Hunter names its mission, in game and on the website (#3760)", () => {
		const mission = missionOf("wave30", "on_titan");
		const text = mission?.challenges.giant_hunter?.desc;
		expect(text).toContain(mission?.name ?? "no name");
		const goal = configs
			.find((c) => c.file === "mvm_on_titan")
			?.challenges.find(([id]) => id === "giant_hunter")?.[1];
		expect(goal?.desc).toBe(text);
	});

	test("a mission has enough waves for each wave goal", () => {
		const most = Math.max(...missions.map(({ waves }) => waves));
		for (const [id, block] of goals.filter(([key]) =>
			key.startsWith("wave_")
		)) {
			expect(Number(block.wave), id).toBeLessThanOrEqual(most);
		}
	});
});
