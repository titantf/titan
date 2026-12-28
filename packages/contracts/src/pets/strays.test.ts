import { describe, expect, test } from "bun:test";

import { EGG_SPECIES_IDS } from "./egg-pools";
import { PET_EGG_KEYS, PET_EGG_RARITY } from "./eggs";
import { PET_RARITIES } from "./genes";
import { petSpecies } from "./species";
import {
	hasStrays,
	STRAY_HOMES,
	STRAY_RARITY_ODDS,
	strayHome,
	straySpecies,
	strayWinPct,
} from "./strays";

const MAPS = [
	"cp_degrootkeep",
	"cp_process_final",
	"ctf_snowfall_final",
	"koth_harvest_event",
	"mvm_mannworks",
	"pass_brickyard",
	"pl_wutville_event",
	"zi_murky",
];

const idsOn = (map: string) =>
	PET_RARITIES.flatMap((rarity) =>
		straySpecies(rarity, map).map(({ species }) => species)
	);

describe("stray pets", () => {
	test("the odds of the rarities are out of 1000, rarer is less often", () => {
		const odds = PET_RARITIES.map((rarity) => STRAY_RARITY_ODDS[rarity]);
		expect(odds.reduce((sum, one) => sum + one, 0)).toBe(1000);
		expect(odds).toEqual([...odds].sort((a, b) => b - a));
	});

	test("each egg has the rarity of its rank", () => {
		expect(PET_EGG_KEYS.map((key) => PET_EGG_RARITY[key])).toEqual([
			...PET_RARITIES,
		]);
	});

	test("every map has a species of every rarity", () => {
		for (const map of MAPS) {
			for (const rarity of PET_RARITIES) {
				expect(straySpecies(rarity, map).length).toBeGreaterThan(0);
			}
		}
	});

	test("every species turns up somewhere", () => {
		const seen = new Set(MAPS.flatMap(idsOn));
		const all = PET_EGG_KEYS.flatMap((key) => EGG_SPECIES_IDS[key]);
		expect(all.filter((id) => !seen.has(id))).toEqual([]);
	});

	test("a species has one home at most, and it exists", () => {
		const ids = STRAY_HOMES.flatMap(({ species }) => species);
		expect(new Set(ids).size).toBe(ids.length);
		expect(ids.filter((id) => !petSpecies(id))).toEqual([]);
	});

	test("some live on their own maps only", () => {
		expect(strayHome(97)).toBe("Mann vs. Machine maps");
		expect(strayHome(1)).toBeNull();
		expect(idsOn("mvm_mannworks")).toContain(97);
		expect(idsOn("cp_process_final")).not.toContain(97);
		// A winter map of Valve is no Halloween map.
		expect(idsOn("pl_wutville_event")).toContain(55);
		expect(idsOn("pl_wutville_event")).not.toContain(39);
		expect(idsOn("KOTH_HARVEST_EVENT")).toContain(39);
	});

	test("none in Slender Fortress", () => {
		expect(hasStrays("slender_forest")).toBe(false);
		expect(hasStrays("sf2_mansion")).toBe(false);
		expect(hasStrays("koth_harvest_final")).toBe(true);
	});

	test("the favourite food counts double, up to 100 %", () => {
		expect(strayWinPct("Mythic", false)).toBe(8);
		expect(strayWinPct("Mythic", true)).toBe(16);
		expect(strayWinPct("Common", true)).toBe(100);
	});
});
