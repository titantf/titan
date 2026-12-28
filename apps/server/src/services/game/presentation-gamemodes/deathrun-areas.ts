// Where a Deathrun course starts and ends on each map of the rotation (#4164),
// read from the maps: the runners' spawn room, and the line, door or teleport
// that ends the course. What staff set in game comes first (GameDeathrunArea).
import type { DeathrunArea } from "@hype/game-contract";

/** By map name in lower case: the lowest corner, then the highest one. */
export const DEATHRUN_AREAS: Record<
	string,
	{ finish?: DeathrunArea; start?: DeathrunArea } | undefined
> = {
	dr_aconian_final: {
		finish: [8960, 3296, -1752, 9072, 3424, -1624],
		start: [3120, 6192, 6024, 3824, 6896, 6216],
	},
	dr_airbase_v4a: {
		finish: [544, 3840, -496, 552, 4032, -352],
		start: [-289, -224, 16, 224, 288, 208],
	},
	dr_backrooms_v2a: {
		finish: [8160, 5216, 0, 8736, 5408, 128],
		start: [-128, -128, -575, 640, 384, -383],
	},
	dr_badger_escape_rc1: {
		finish: [7600, -1040, -623, 7968, -1024, -494],
		start: [-432, -214, -62, 224, 253, 130],
	},
	dr_bandicoot_egypt_v8: {
		finish: [5696, 2368, -176, 5824, 2496, -112],
		start: [-480, -384, -288, 160, 384, -96],
	},
	dr_castle_steveh_2c: {
		finish: [-192, -2016, 2240, 256, -1888, 2272],
		start: [-1760, -2848, 800, -1056, -2208, 992],
	},
	dr_chipper_v3: {
		finish: [5888, 256, -1424, 6368, 768, -1422],
		start: [-1090, -64, 1, -448, 576, 193],
	},
	dr_cyberpunk_v2_fix3: {
		finish: [1924, -2056, 1088, 2532, -1544, 1280],
		start: [4896, -2284, 836, 5516, -1608, 1164],
	},
	dr_dangerzone_fin4l: {
		finish: [3512, 11_540, -3809, 3877, 11_857, -3758],
		start: [-508, -1058, 42, 447, -401, 246],
	},
	dr_delay_b3: {
		finish: [1936, -5997, -1488, 1944, -5748, -1359],
		start: [-384, 224, -76, 384, 832, 116],
	},
	dr_derelict_prime_x: {
		finish: [-3764, -11_568, -1000, -3564, -11_560, -800],
		start: [-1924, -11_466, -1048, -820, -10_934, -856],
	},
	dr_divinity_vfinal: {
		finish: [14_160, -120, -192, 14_288, 248, -64],
		start: [-400, -288, -252, 240, 416, -60],
	},
	dr_dlux_nightfall_v2: {
		finish: [-1440, 3792, 0, -992, 3840, 128],
		start: [-608, -608, -64, 96, 160, 129],
	},
	dr_dungeon_beta: {
		finish: [2832, 4584, -2240, 2864, 4840, -2080],
		start: [2132, -1600, 59, 3332, -1280, 251],
	},
	dr_etard_b4: {
		finish: [-160, 7088, 0, -128, 7184, 128],
		start: [-384, -352, -48, 384, 160, 144],
	},
	dr_fall_guys_v1: {
		finish: [12_876, 512, 1024, 12_880, 2560, 1120],
		start: [1232, 1296, 992, 1792, 2288, 1184],
	},
	dr_hallway_final: {
		finish: [709, 301, -2125, 810, 397, -2031],
		start: [-266, -403, -195, 259, 106, -3],
	},
	dr_industrial_v2b: {
		finish: [-10_864, -1280, -1536, -10_848, -1024, -1328],
		start: [2477, -1403, -119, 2989, -635, 73],
	},
	dr_mineshaft_final: {
		finish: [2432, 1104, 1024, 2688, 1120, 1280],
		start: [-3808, 32, 2257, -3360, 480, 2449],
	},
	dr_multirun_final1: {
		finish: [-3038, 13_634, -791, -2534, 14_089, -312],
		start: [-4912, -2040, 2798, -4448, -1272, 2990],
	},
	dr_neonoir_impossible_v9x: {
		finish: [5300, -1256, -5704, 6084, -1112, -5120],
		start: [-6208, 10_480, 784, -5312, 11_716, 1381],
	},
	dr_nighttown_v1_3: {
		finish: [-8992, 4608, 395, -8736, 5152, 672],
		start: [1510, -1024, -88, 1830, 736, 104],
	},
	dr_outrun_v1c: {
		finish: [8376, 8384, -607, 8504, 8832, -472],
		start: [258, 198, 0, 834, 886, 193],
	},
	dr_paradoxal_b9: {
		finish: [4081, 5429, 1578, 4431, 5609, 1726],
		start: [3068, -2830, 1, 3900, -2374, 193],
	},
	dr_playstation: {
		finish: [384, 64, 9080, 640, 320, 9228],
		start: [-1400, -48, -312, -840, 512, -120],
	},
	dr_psykopat2_v2: {
		finish: [1280, 256, -672, 1700, 672, -520],
		start: [-3700, -3024, -732, -3252, -2192, -540],
	},
	dr_r60d_redux_fix4b: {
		finish: [571, -7040, -2621, 807, -6976, -2276],
		start: [-506, -7258, -1576, 377, -6801, -1384],
	},
	dr_retroland_fix: {
		finish: [-1408, -3072, 16, -1088, -2496, 144],
		start: [-1112, -48, -20, -504, 560, 184],
	},
	dr_safety_first_final: {
		finish: [7360, 12_032, -1008, 7488, 12_192, -920],
		start: [-232, -288, -56, 232, 256, 136],
	},
	dr_sawmill_final: {
		finish: [-5388, -4712, -2048, -5380, -4632, -1912],
		start: [-804, 153, -64, -13, 729, 128],
	},
	dr_scprun_v3_fix: {
		finish: [-937, 51, -270, -744, 156, -142],
		start: [3129, -7924, -626, 3836, -7232, -432],
	},
	dr_supermario64_v6b: {
		finish: [10_252, -96, -1536, 10_540, 410, -1408],
		start: [-7268, -264, -64, -6540, 440, 128],
	},
	dr_supermarket_v4b: {
		finish: [3224, -4112, -152, 3512, -4104, 71],
		start: [263, -3737, -250, 1290, -3304, -58],
	},
	dr_supermonkeyball_v5a: {
		finish: [-5524, 10_912, 512, -5408, 10_976, 600],
		start: [-352, -4128, 65, 352, -3552, 257],
	},
	dr_tantrum: {
		finish: [9560, 6272, 160, 9640, 6280, 288],
		start: [32, 32, 98, 736, 736, 290],
	},
	dr_timetravel_fix: {
		finish: [-1032, -6256, 160, -840, -6224, 304],
		start: [-864, 488, 192, -352, 992, 384],
	},
	dr_trollrun_final_fix: {
		finish: [8, -767, -502, 240, -736, -406],
		start: [-96, -96, -56, 608, 544, 136],
	},
	dr_trump_tower: {
		finish: [-5014, 2810, 2722, -5010, 2982, 2858],
		start: [408, 712, 16, 1256, 1176, 208],
	},
	dr_undertale_finished_v2fix2: {
		finish: [-3954, -1370, 1593, -3864, -1366, 1707],
		start: [-4577, 1238, 1827, -3983, 1893, 2020],
	},
	dr_windows_xp: {
		finish: [-1280, 1488, -984, -1168, 1584, -872],
		start: [-2304, -1772, -527, -1856, -956, -335],
	},
	dr_winterhill_beta2: {
		finish: [-12_160, 8704, -6496, -11_648, 9216, -6464],
		start: [-1068, -952, -16, -456, -524, 192],
	},
	dr_wintervalley_final: {
		finish: [2306, -11_756, -496, 2558, -11_748, -386],
		start: [-873, 11_744, -56, 312, 12_816, 208],
	},
	dr_wolfenstein_v1_2: {
		finish: [1230, 2194, 932, 1330, 2318, 1060],
		start: [-128, -160, -47, 640, 376, 145],
	},
	dr_woods_b5: {
		finish: [3750, -1603, -86, 3885, -1601, 86],
		start: [-288, -480, 0, 224, 32, 192],
	},
	vsh_dr_4halls_v7: {
		finish: [-1978, 2250, 0, -1962, 3026, 512],
		start: [-3086, 1850, -32, -2190, 2362, 160],
	},
	vsh_dr_bank_v13: {
		finish: [-1120, 2755, 592, -1080, 2855, 720],
		start: [-964, 1315, 536, -132, 1979, 736],
	},
	vsh_dr_forest_b7: {
		finish: [8832, 11_312, 324, 8924, 11_324, 440],
		start: [2144, 6112, 16, 2848, 6560, 208],
	},
	vsh_dr_office_v2: {
		finish: [6872, 1764, 96, 7036, 2108, 232],
		start: [-864, 32, 196, -288, 608, 388],
	},
};
