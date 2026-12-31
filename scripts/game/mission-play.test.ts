import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { wavesThatGoWrong } from "./mission-play";

const MVM = join(import.meta.dir, "..", "..", "game", "custom", "mvm");
const FOLDERS = [
	"population",
	"population-community",
	"potato-memes/scripts/population",
];
/** Over 5,000 waves, each played twice. */
const TIMEOUT = 120_000;

/**
 * Waves that stay as their author made them, by popfile in lower case. A new mission does not belong here.
 */
const LEFT_ALONE = new Map<string, number[]>([
	// Support robots that show a text or a clock, and never fight.
	["mvm_coastrock_rc1_1_adv_coastal_calamity.pop", [4]],
	["mvm_yucatan_rc4_adv_fallout_frenzy.pop", [6]],
	// Picture and trick groups that never have to come.
	["mvm_doppler_b14_adv_endothermic_espionage.pop", [6]],
	["mvm_meltdown_rc5_int_power_palooza.pop", [2]],
	["mvm_oilrig_rc5d_int_petrolleum_pandemonium.pop", [3]],
	["mvm_rustvalley_rc4_int_ujealous.pop", [7]],
	["mvm_sharp_rc9_int_circuit_board_torture.pop", [2, 4]],
	["mvm_silentsky_rc4_int_mayfield_heights.pop", [1, 2, 3, 4, 5, 6, 7]],
	["mvm_silentsky_rc4_int_probably_not_a_problem.pop", [2]],
	["mvm_spacepost_rc1_int_pisses_on_the_moon.pop", [6]],
	["mvm_spacepost_rc1b_int_pisses_on_the_moon.pop", [6]],
	["mvm_transmission_rc7a_adv_white_noise.pop", [4]],
	["mvm_underground_rc3_int_welcome_to_my_mine.pop", [6]],
]);

/** Missions that the servers never offer, in lower case. */
const PULLED = new Set(
	readFileSync(join(MVM, "missions-pulled.txt"), "utf8")
		.split("\n")
		.map((line) => line.split("//")[0]?.trim().toLowerCase())
);

const isOurs = (file: string): boolean => {
	const name = file.toLowerCase();
	return (
		name.endsWith(".pop") &&
		// Machine Attacks has walks and scenes of its own between its robots.
		!name.startsWith("mvm_ma_") &&
		!PULLED.has(name.slice(0, -".pop".length))
	);
};

const mission = (...groups: string[]) =>
	`WaveSchedule { Wave { ${groups.map((group) => `WaveSpawn { Where spawnbot ${group} TFBot { } }`).join(" ")} } }`;

const support = (maxActive: number) =>
	`Support 1 TotalCount 50 MaxActive ${maxActive} SpawnCount 1`;

describe("waves played on paper", () => {
	test("a wave ends when its robots are dead", () => {
		expect(
			wavesThatGoWrong(
				mission(
					"Name a TotalCount 30 MaxActive 10 SpawnCount 5",
					"WaitForAllDead a TotalCount 4 MaxActive 4 SpawnCount 2",
					support(5)
				)
			)
		).toEqual([]);
	});

	test("finds support robots that hold every place", () => {
		const last = "WaitForAllDead A TotalCount 4 MaxActive 4 SpawnCount 4";
		const first = "Name a TotalCount 1 WaitBeforeStarting 30";
		expect(wavesThatGoWrong(mission(first, last, support(19)))).toEqual([
			{ end: "hangs", supportLives: true, wave: 1 },
			// The next ones come at once, while the dead ones still keep their places.
			{ end: "hangs", supportLives: false, wave: 1 },
		]);
		expect(wavesThatGoWrong(mission(first, last, support(9)))).toEqual([]);
	});

	test("finds a wave that ends while a group above still waits", () => {
		const first = "Name a TotalCount 5 MaxActive 5";
		const next = "Name b WaitForAllDead a TotalCount 5 MaxActive 5";
		expect(wavesThatGoWrong(mission(next, first))).toEqual([
			{ end: "ends early", supportLives: true, wave: 1 },
			{ end: "ends early", supportLives: false, wave: 1 },
		]);
		expect(wavesThatGoWrong(mission(first, next))).toEqual([]);
	});

	test("finds groups that wait for each other", () => {
		const ends = wavesThatGoWrong(
			mission(
				"Name a WaitForAllDead b TotalCount 5",
				"Name b WaitForAllDead a TotalCount 5",
				"TotalCount 5"
			)
		).map(({ end }) => end);
		expect(ends).toEqual(["ends early", "ends early"]);
	});

	test(
		"every wave of ours sends all its robots and ends",
		() => {
			const faults = FOLDERS.flatMap((folder) =>
				readdirSync(join(MVM, folder))
					.filter(isOurs)
					.flatMap((file) =>
						wavesThatGoWrong(readFileSync(join(MVM, folder, file), "latin1"))
							.filter(
								({ wave }) =>
									!LEFT_ALONE.get(file.toLowerCase())?.includes(wave)
							)
							.map(
								({ end, supportLives, wave }) =>
									`${file}: wave ${wave} ${end}, support robots ${supportLives ? "left alive" : "killed"}`
							)
					)
			);
			expect(faults).toEqual([]);
		},
		TIMEOUT
	);
});
