import { describe, expect, test } from "bun:test";

import { MAP_MODE_LABEL, MAP_MODES, modeOfMap } from "./maps-limits";

describe("the mode of a map", () => {
	test("a prefix that is a mode, and prefixes with another name", () => {
		const modes = {
			ba_jail_casuarina_b5: "jailbreak",
			bhop_goldsrc_tf2: "bhop",
			DR_Airbase_v4a: "deathrun",
			koth_viaduct: "koth",
			ph_amazon_a2: "prophunt",
			saxton_arena: "vsh",
			slender_hospice_b6a: "slender",
			szf_4way_v12: "zombies",
			tfdb_octagon: "dodgeball",
			zom_day_z_v1: "zombies",
		} as const;
		for (const [map, mode] of Object.entries(modes)) {
			expect(modeOfMap(map)).toBe(mode);
		}
	});

	test("a Deathrun map for the Saxton Hale plugin is Deathrun", () => {
		expect(modeOfMap("vsh_dr_bank_v12a")).toBe("deathrun");
		expect(modeOfMap("VSH_DR_Office_v2")).toBe("deathrun");
		expect(modeOfMap("vsh_drejun_v3")).toBe("vsh");
	});

	test("anything else is other", () => {
		expect(modeOfMap("tycoon_factory")).toBe("other");
		expect(modeOfMap("billiards")).toBe("other");
		expect(modeOfMap("")).toBe("other");
	});

	test("no two modes share a name", () => {
		const labels = MAP_MODES.map((mode) => MAP_MODE_LABEL[mode]);
		expect(new Set(labels).size).toBe(MAP_MODES.length);
	});
});
