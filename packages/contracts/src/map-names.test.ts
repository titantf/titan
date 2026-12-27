import { describe, expect, test } from "bun:test";

import { mapNames, playedMapName } from "./map-names";

describe("map names", () => {
	test("read as players say them, without mode, version and folder", () => {
		const names = [
			["cp_orange_transport_alpha3", "Orange Transport"],
			["cp_orange_x3", "Orange X3"],
			["ctf_2fort", "2Fort"],
			["gg_SkiResort_v2", "SkiResort"],
			["itemtest", "Itemtest"],
			["koth_lakeside_final", "Lakeside"],
			["MVM_DECOY", "Decoy"],
			["mvm_30wave_of_the_dead", "30 Wave of the Dead"],
			["mvm_4_5_3_15_25_a42", "4 5 3 15 25"],
			["mvm_akure_rc1a", "Akure"],
			["mvm_cactuscanyon_b4", "Cactus Canyon"],
			["mvm_cargoship_v2a6", "Cargoship"],
			["mvm_coaltown", "Coal Town"],
			["mvm_coastrock_rc1_1", "Coastrock"],
			["mvm_decoyxma", "Decoy Xmas"],
			["mvm_ma_ep12b1_3_v3", "Machine Attacks Episode 12B1"],
			["mvm_ma_ep1_3_1", "Machine Attacks Episode 1"],
			["mvm_ma_ep6_3_v4", "Machine Attacks Episode 6"],
			["mvm_potassium_release3", "Potassium"],
			["mvm_snowpine_rc4_fix1", "Snowpine"],
			["mvm_swirl_event_rc7a", "Swirl Event"],
			["mvm_thedust_b3", "The Dust"],
			["mvm_totalwar", "Total War"],
			["mvm_warehouse_v2_03_d", "Warehouse"],
			["slender_aquatica_classic3", "Aquatica Classic 3"],
			["slender_badwater_basin_wip", "Badwater Basin WIP"],
			["slender_containmentbreach_v2a", "Containment Breach"],
			["slender_egyptmansion_a3", "Egypt Mansion"],
			["slender_fiveroundsatfreddys_b5", "Five Rounds at Freddy's"],
			["slender_mountaincomplex_v2b", "Mountain Complex"],
			["slender_newfnaf3_b2_demonhamster", "New FNaF 3 Demonhamster"],
			["slender_noexit_b2c", "No Exit"],
			["slender_return_to_freddys_b3", "Return to Freddy's"],
			["slender_scp_087_b_v3b", "SCP 087 B"],
			["workshop/pl_frontier_final.ugc123", "Frontier"],
		] as const;
		for (const [map, name] of names) {
			expect(playedMapName(map)).toBe(name);
		}
	});

	test("a name without words stays as it is", () => {
		expect(playedMapName("SlideRaceSunrise_v2")).toBe("SlideRaceSunrise");
		expect(playedMapName("")).toBe("");
	});

	test("two versions of one map in a list say which is which", () => {
		expect([
			...mapNames([
				"mvm_estate_rc1",
				"mvm_estate_rc3",
				"mvm_estate_rc3",
				"mvm_akure_rc1a",
				"mvm_snow",
				"mvm_snow_rc4_fix1",
			]).values(),
		]).toEqual([
			"Estate (rc1)",
			"Estate (rc3)",
			"Akure",
			"Snow",
			"Snow (rc4 fix1)",
		]);
	});
});
