import { describe, expect, test } from "bun:test";

import {
	CLIP_WEAPONS,
	clipHold,
	clipWeaponRule,
	weaponShownAt,
} from "../src/clip-weapons";

const UNKNOWN = "no TF2 rule known";

describe("clipWeaponRule", () => {
	test("every row names the game file it comes from", () => {
		for (const rule of CLIP_WEAPONS) {
			expect(rule.source.length).toBeGreaterThan(20);
		}
	});

	test("the clips the stage plays all have a row", () => {
		const clips: [string, string][] = [
			["scout", "stand_item1"],
			["scout", "run_item2"],
			["soldier", "stand_secondary2"],
			["pyro", "crouch_melee_allclass"],
			["heavy", "stand_primary"],
			["engineer", "stand_building"],
			["engineer", "cheer_pda"],
			["spy", "stand_pda"],
			["medic", "taunt07"],
			["sniper", "taunt02"],
			["demoman", "rps_start"],
			["spy", "tailored_terminal"],
		];
		for (const [cls, name] of clips) {
			expect(clipWeaponRule(cls, name).source).not.toContain(UNKNOWN);
		}
	});

	test("a clip no row covers keeps the loadout's weapon", () => {
		expect(clipWeaponRule("heavy", "no_such_clip").hold).toBe("held");
	});
});

describe("clipHold", () => {
	test("poses hold what TF2 holds", () => {
		expect(clipHold("heavy", "idle").hold).toBeNull();
		expect(clipHold("heavy", "loser").hold).toBeNull();
		expect(clipHold("heavy", "proud").hold).toBe("primary");
		expect(clipHold("spy", "winner").hold).toBe("melee");
		expect(clipHold("medic", "menu_idle").hold).toBe("secondary");
		expect(clipHold("engineer", "menu_idle").hold).toBe("melee");
		expect(clipHold("soldier", "menu_idle").hold).toBe("primary");
	});

	test("taunts with no weapon hold none", () => {
		for (const name of ["conga", "kazotsky_kick", "zoomin_broom", "box_trot"]) {
			expect(clipHold("spy", name).hold).toBeNull();
		}
	});

	test("a slot's set leaves out weapons with sets of their own", () => {
		const melee = clipHold("demoman", "stand_melee");
		expect(melee.avoid).toContain(132);
		expect(melee.avoid).toContain(264);
		expect(clipHold("demoman", "stand_item1").only).toContain(132);
		expect(clipHold("demoman", "stand_primary").avoid).toEqual([]);
	});

	test("the class select pose holds the slot's weapon, whatever it is", () => {
		expect(clipHold("demoman", "menu_idle").avoid).toEqual([]);
	});
});

describe("weaponShownAt", () => {
	const scoutPistol = clipHold("scout", "taunt02").hidden;

	test("hides the weapon between its events", () => {
		expect(weaponShownAt(scoutPistol, 0.05)).toBe(true);
		expect(weaponShownAt(scoutPistol, 0.5)).toBe(false);
		expect(weaponShownAt(scoutPistol, 0.9)).toBe(true);
	});

	test("a span that runs to the end holds through the last frame", () => {
		expect(weaponShownAt([[0, 1]], 1)).toBe(false);
		expect(weaponShownAt([[0, 0.99]], 0.995)).toBe(true);
		expect(weaponShownAt([], 0.5)).toBe(true);
	});
});
