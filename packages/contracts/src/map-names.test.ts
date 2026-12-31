import { describe, expect, test } from "bun:test";

import { mapNames, missionWithMap, playedMapName } from "./map-names";

describe("map names", () => {
	test("read as players say them, without mode, version and folder", () => {
		const names = [
			["cp_orange_transport_alpha3", "Orange Transport"],
			["cp_orange_x3", "Orange X3"],
			["ctf_2fort", "2Fort"],
			["gg_SkiResort_v2", "SkiResort"],
			["itemtest", "Itemtest"],
			["koth_king", "Kong King"],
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
			["mvm_ghost_town_chapter_iii", "Ghost Town Chapter III"],
			["mvm_hoovydam_b10", "Hoovy Dam"],
			["mvm_koipond_beta", "Koi Pond"],
			["mvm_l6f_deadfortress_a", "Left 6 Fortress Dead Fortress A"],
			["mvm_ma_ep12b1_3_v3", "Machine Attacks Episode 12B1"],
			["mvm_ma_ep1_3_1", "Machine Attacks Episode 1"],
			["mvm_ma_ep6_3_v4", "Machine Attacks Episode 6"],
			["mvm_maplehill_rc1", "Maple Hill"],
			["mvm_oxidize_rr18", "Oxidize RR18"],
			["mvm_potassium_release3", "Potassium"],
			["mvm_shiverpeak_rc4c", "Shiver Peak"],
			["mvm_snowpine_rc4_fix1", "Snowpine"],
			["mvm_snowwharf_b1", "Snow Wharf"],
			["mvm_swirl_event_rc7a", "Swirl Event"],
			["mvm_thedust_b3", "The Dust"],
			["mvm_totalwar", "Total War"],
			["mvm_warehouse_v2_03_d", "Warehouse"],
			["slender_aquatica_classic3", "Aquatica Classic 3"],
			["slender_badwater_basin_wip", "Badwater Basin WIP"],
			["slender_containmentbreach_v2a", "Containment Breach"],
			["slender_de_dust2_a1_fix1", "Dust 2"],
			["slender_egyptmansion_a3", "Egypt Mansion"],
			["slender_fiveroundsatfreddys_b5", "Five Rounds at Freddy's"],
			["slender_mountaincomplex_v2b", "Mountain Complex"],
			["slender_newfnaf3_b2_demonhamster", "New FNaF 3 Demonhamster"],
			["slender_noexit_b2c", "No Exit"],
			["slender_return_to_freddys_b3", "Return to Freddy's"],
			["slender_scp_087_b_v3b", "SCP-087-B"],
			["workshop/pl_frontier_final.ugc123", "Frontier"],
		] as const;
		for (const [map, name] of names) {
			expect(playedMapName(map)).toBe(name);
		}
	});

	test("a first word that is no mode is part of the name", () => {
		const names = [
			["bowl_alley_rc1", "Bowl Alley"],
			["chill_cabin_final", "Chill Cabin"],
			["crypto_forest_a2", "Crypto Forest"],
			["manor_of_mischief", "Manor of Mischief"],
			["mario_kart_2012_b3", "Mario Kart 2012"],
			["my_world_x9b", "My World"],
			["restless_plaza_b2", "Restless Plaza"],
			["tf2ware_ultimate_fix", "TF2Ware Ultimate"],
			["tycoon_factory", "Tycoon Factory"],
			["xmas_party_b5", "Xmas Party"],
		] as const;
		for (const [map, name] of names) {
			expect(playedMapName(map)).toBe(name);
		}
	});

	test("a number typed onto a word stands on its own", () => {
		const names = [
			["dr_tf2_hotel_v2", "TF2 Hotel"],
			["koth_corridors2_b1", "Corridors 2"],
			["mre_highschool_a8d2", "Highschool"],
			["mvm_5gorge_cp", "5Gorge CP"],
			["mvm_turbine_mvm", "Turbine MvM"],
			["ph_007facility_b1", "007facility"],
			["surf_kitsune2_fix", "Kitsune 2"],
			["surf_polygon_tf2", "Polygon TF2"],
			["vsh_2fortdesk_v8", "2Fort Desk"],
			["vsh_titantf_park_a1", "titan.tf Park"],
		] as const;
		for (const [map, name] of names) {
			expect(playedMapName(map)).toBe(name);
		}
	});

	test("the boss maps read as words, not as file names", () => {
		const names = [
			["vsh_jsa_b1", "JSA"],
			["vsh_mannco_datacenter_b3", "Mann Co. Datacenter"],
			["vsh_manncohq_v14", "Mann Co. HQ"],
			["vsh_newyork", "New York"],
			["vsh_skyacademy", "Sky Academy"],
			["vsh_spacestation", "Space Station"],
			["vsh_sunsetvalley", "Sunset Valley"],
			["vsh_tinyrock", "Tiny Rock"],
		] as const;
		for (const [map, name] of names) {
			expect(playedMapName(map)).toBe(name);
		}
	});

	test("a Deathrun map for the Saxton Hale plugin says VSH last", () => {
		const names = [
			["dr_bank_v11", "Bank"],
			["dr_bank_v11_vsh", "Bank VSH"],
			["vsh_dr_4halls_v6", "4 Halls VSH"],
			["vsh_dr_bank_v12a", "Bank VSH"],
		] as const;
		for (const [map, name] of names) {
			expect(playedMapName(map)).toBe(name);
		}
	});

	test("the prefix of a community mode is not part of the name", () => {
		const names = [
			["2koth_abbey", "Abbey"],
			["slender_skyhigh_vshfit_a1", "Skyhigh VSH Fit"],
			["szf_turtle_attack", "Turtle Attack"],
			["trade_plaza", "Plaza"],
			["VSH_Skirmish", "Skirmish"],
		] as const;
		for (const [map, name] of names) {
			expect(playedMapName(map)).toBe(name);
		}
	});

	test("a name without words stays as it is", () => {
		expect(playedMapName("SlideRaceSunrise_v2")).toBe("SlideRaceSunrise");
		expect(playedMapName("")).toBe("");
	});

	test("a mission says its map, unless it has the name of the map", () => {
		const named = (map: string, name: string) => missionWithMap({ map, name });
		expect(named("mvm_decoy", "Expert")).toBe("Expert (Decoy)");
		expect(named("mvm_hellburg_b2", "Hellburg")).toBe("Hellburg");
		expect(named("", "Expert")).toBe("Expert");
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
