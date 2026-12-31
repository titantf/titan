import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
	eventsNotDefined,
	missionsWithoutSpawn,
	relaysNotOnMap,
	waitsForNobody,
	wavesStartingWithout,
} from "./mission-waits";

const MVM = join(import.meta.dir, "..", "..", "game", "custom", "mvm");
const FOLDERS = [
	"population",
	"population-community",
	"potato-memes/scripts/population",
];

/**
 * Waits for nobody that stay as their author made them, in lower case: the first groups of a wave, jokes, picture
 * groups, and places where nobody can tell which group was meant. A new mission does not belong here.
 */
const LEFT_ALONE = new Map<string, string[]>([
	["mvm_4_5_3_15_25_a42_int_miss_io_n.pop", ["demomans"]],
	["mvm_aeon_a16_int_janitor_aisle_5.pop", ["wave4phase1_s"]],
	["mvm_affinity_b3_intermediate.pop", ["wave06b3"]],
	["mvm_badwater_final_adv_advanced2.pop", ["wave02b"]],
	["mvm_berserker_a6_adv_advanced.pop", ["s1a3_cp2"]],
	["mvm_bigsnow_adv_advanced2.pop", ["wave01c"]],
	["mvm_cliffside_b6_adv_advanced1.pop", ["wave03b", "wave03a_tank"]],
	["mvm_cliffside_b6_adv_red_canyon_tragedy.pop", ["end"]],
	["mvm_decoyinvasion_adv_default.pop", ["wave01c"]],
	["mvm_diverge_b4_int_default.pop", ["wave1scout1"]],
	["mvm_estate_rc1_adv_enclave_eviction.pop", ["wave04c"]],
	["mvm_estate_rc1_int_tectonic_factory.pop", ["wave02pre"]],
	["mvm_estate_rc3_adv_enclave_eviction.pop", ["wave04c"]],
	["mvm_estate_rc3_int_tectonic_factory.pop", ["wave02pre"]],
	["mvm_fiori_b2_nor_default.pop", ["wave03a", "wave05b"]],
	["mvm_goldbend_b12_nor_normal2.pop", ["giantshotgunsubwave01"]],
	[
		"mvm_havana_b3_adv_cuban_calamity.pop",
		["wave3a_giantheavy", "wave5b_snipers"],
	],
	["mvm_havana_b3_adv_havandemonium.pop", ["wave05b"]],
	["mvm_havana_rc4_adv_havandemonium.pop", ["wave05b"]],
	["mvm_hideout_b3_int_chili_sabotage.pop", ["22"]],
	["mvm_highrise_adv_advanced2.pop", ["wave01c"]],
	["mvm_isolation_rc3_adv_mannstorm.pop", ["5a"]],
	["mvm_metro_rc3_int_steel_skyline.pop", ["w1_01_a"]],
	["mvm_nox_b3_adv_advanced1.pop", ["wave02b"]],
	["mvm_oilrig_rc3_int_the_sixshot_sergeant.pop", ["conchbosst"]],
	["mvm_oxidize_rc18_int_biome_battle.pop", ["w1_01"]],
	["mvm_piratesbeach_planet_v02_adv_advanced.pop", ["w_2"]],
	["mvm_potassium_release3_adv_advanced.pop", ["w2_02"]],
	["mvm_potassium_release3_int_default.pop", ["w2_01"]],
	["mvm_powerplant_rc5_adv_cataclysmic_complex.pop", ["boss1"]],
	["mvm_processingv1_adv_br_advanced2.pop", ["wave01c"]],
	["mvm_processingv1_int_ct_intermediate2.pop", ["wave01_heavy_rush"]],
	["mvm_production_rc6_adv_frightful_freight.pop", ["wave5b"]],
	["mvm_prorock_v2_adv_advanced2.pop", ["wave01c"]],
	["mvm_relic_a3_nor_default.pop", ["w1b"]],
	["mvm_saxford_rc2_adv_stoutyard_scrap.pop", ["wave05a"]],
	[
		"mvm_sequoia_rc4_exp_trash.pop",
		[
			"3a",
			"3b",
			"3c",
			"3d",
			"3e",
			"7e",
			"7f",
			"12a",
			"12b",
			"12c",
			"12d",
			"12e",
		],
	],
	["mvm_sequoia_rc4_int_tf2wood.pop", ["wave_2"]],
	[
		"mvm_sequoia_rc8_exp_trash.pop",
		[
			"3a",
			"3b",
			"3c",
			"3d",
			"3e",
			"7e",
			"7f",
			"12a",
			"12b",
			"12c",
			"12d",
			"12e",
		],
	],
	["mvm_sequoia_rc8_int_tf2wood.pop", ["wave_2"]],
	["mvm_shiverpeak_rc4c_int_coldfront_coalition.pop", ["wave05c"]],
	["mvm_silentsky_rc4_int_probably_not_a_problem.pop", ["wave01", "pissintro"]],
	["mvm_skullcove_adv_666_hell_overdrive.pop", ["wave57"]],
	["mvm_skullcove_exp_nightmare2.pop", ["wave05d"]],
	["mvm_skullcove_int_ultimate.pop", ["wave01_heavy_rush", "wave01c"]],
	["mvm_spybase_b4_int_default.pop", ["1w1a"]],
	["mvm_storage_a2_int_default.pop", ["stage1boss"]],
	["mvm_trainyard_rc3d_nor_default.pop", ["w1_final", "w4_final"]],
	["mvm_trainyard_rc9_nor_default.pop", ["w1_final", "w4_final"]],
	["mvm_turntabled_a3_adv_advanced1.pop", ["w3_giant_heavy_last_push_gate"]],
	["mvm_underground_rc3_adv_mineral_masher.pop", ["wave1a2"]],
	["mvm_winter_b5_adv_advanced3.pop", ["wave04ñ"]],
	["mvm_yiresa_rc5a_exp_tableflip.pop", ["w5_scout_melee_support_fake"]],
]);

const popfiles = FOLDERS.flatMap((folder) =>
	readdirSync(join(MVM, folder))
		.filter((file) => file.toLowerCase().endsWith(".pop"))
		.map((file) => ({
			file,
			text: readFileSync(join(MVM, folder, file), "latin1"),
		}))
);

describe("names that lead nowhere", () => {
	test("finds a wait for a group that the wave does not have", () => {
		const mission = (wait: string) =>
			`WaveSchedule { Wave { WaveSpawn { Name Other } }
			Wave { WaveSpawn { Name Red_a } WaveSpawn { ${wait} } } }`;
		expect(waitsForNobody(mission("WaitForAllDead red_A"))).toEqual([]);
		expect(waitsForNobody(mission("WaitForAllSpawned Red_b"))).toEqual([
			{ name: "red_b", wave: 2 },
		]);
		expect(waitsForNobody(mission('WaitForAllDead "other"'))).toEqual([
			{ name: "other", wave: 2 },
		]);
	});

	test("finds a relay that the map does not have", () => {
		const mission =
			"W { Wave { DoneOutput { Target bombpath_wavefinished Action Trigger } } }";
		expect(relaysNotOnMap("mvm_processingv1_nor_mw.pop", mission)).toEqual([
			"bombpath_wavefinished",
		]);
		expect(relaysNotOnMap("mvm_coaltown_x.pop", mission)).toEqual([]);
	});

	test("no group of ours waits for nobody", () => {
		const faults = popfiles.flatMap(({ file, text }) =>
			waitsForNobody(text)
				.filter(({ name }) => !LEFT_ALONE.get(file)?.includes(name))
				.map(({ name, wave }) => `${file}: wave ${wave} waits for ${name}`)
		);
		expect(faults).toEqual([]);
	});

	test("no mission of ours calls such a relay", () => {
		const faults = popfiles.flatMap(({ file, text }) =>
			relaysNotOnMap(file, text).map((relay) => `${file}: ${relay}`)
		);
		expect(faults).toEqual([]);
	});

	test("finds a Mission block without a spawn", () => {
		const mission = `W { Mission { Objective Spy BeginAtWave 4 TFBot { } }
			Mission { Objective Sniper Where spawnbot BeginAtWave 2 } }`;
		expect(missionsWithoutSpawn(mission)).toEqual([4]);
	});

	test("every Mission block of ours names a spawn", () => {
		const faults = popfiles.flatMap(({ file, text }) =>
			missionsWithoutSpawn(text).map((wave) => `${file}: from wave ${wave}`)
		);
		expect(faults).toEqual([]);
	});

	test("finds a wave whose start does not call an entity", () => {
		const start = (target: string) =>
			`StartWaveOutput { Target ${target} Action Enable }`;
		const mission = `W { Wave { ${start("Bomb")} } Wave { }
			Wave { ${start("bomb")} ${start("other")} } }`;
		expect(wavesStartingWithout(mission, "bomb", "enable")).toEqual([2, 3]);
	});

	// The map turns its bomb off after every won wave and never on again.
	test("every wave on Condemned turns the bomb on", () => {
		const missions = popfiles.filter(({ file }) =>
			file.startsWith("mvm_condemned_b4a_")
		);
		expect(missions.length).toBeGreaterThan(0);
		for (const { file, text } of missions) {
			expect([
				file,
				wavesStartingWithout(text, "flag1_bomb", "enable"),
			]).toEqual([file, []]);
		}
	});

	// The map clears its route arrows, and on Boreal closes the forward upgrade station, only with this relay.
	test("every wave of these missions calls the start relay", () => {
		const names = [
			"mvm_boreal_int_default.pop",
			"mvm_processingv1_nor_dc.pop",
			"mvm_totalwar_nor_decoy.pop",
		];
		const missions = popfiles.filter(({ file }) => names.includes(file));
		expect(missions).toHaveLength(names.length);
		for (const { file, text } of missions) {
			expect([
				file,
				wavesStartingWithout(text, "wave_start_relay", "trigger"),
			]).toEqual([file, []]);
		}
	});

	test("finds a change to attributes that the robot does not have", () => {
		const robot = (second: string) =>
			`W { Templates { Medic {
				ChangeAttributes { Delay 0 Name "Attr1" }
				ChangeAttributes { Delay 5 Name "Attr2" }
				EventChangeAttributes { Attr1 { Skill Hard } ${second} { Skill Hard } }
			} } }`;
		expect(eventsNotDefined(robot("attr2"))).toEqual([]);
		expect(eventsNotDefined(robot("Attr1"))).toEqual(["attr2"]);
	});

	test("every robot of ours has the attributes it changes to", () => {
		const faults = popfiles.flatMap(({ file, text }) =>
			eventsNotDefined(text).map((name) => `${file}: ${name}`)
		);
		expect(faults).toEqual([]);
	});
});
