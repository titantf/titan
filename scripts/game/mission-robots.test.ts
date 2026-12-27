// Robots that come under another robot's name, at the wrong size or without their weapon, because the game
// drops a setting without a word (mission-robots.ts).
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { lostRobotSettings } from "./mission-robots";

const MVM = join(import.meta.dir, "..", "..", "game", "custom", "mvm");
const FOLDERS = [
	"population",
	"population-community",
	"potato-memes/scripts/population",
];

/** Popfiles whose author means it, and the end of the fault that is no fault there. */
const MEANT: Record<string, string> = {
	// A joke robot: a normal one that says it is a giant.
	"mvm_hellburg_nor_default.pop": "a giant without Attributes MiniBoss",
	// No mission uses this template.
	"mvm_maplehill_rc1_int_sensational_syrup.pop":
		"Attributes MiniBoss beside EventChangeAttributes",
	// One Scout for each class, named after it.
	"mvm_silentsky_rc4_int_cheat_sheet.pop":
		"a scout with the name of another class",
	// Settings that change nothing a player sees.
	"mvm_transmission_rc7a_adv_trans-signals_terror.pop":
		"settings for tf_weapon_pistol, which it does not hold",
};

const robot = (body: string) => lostRobotSettings(`TFBot\n{\n${body}\n}`);

describe("robot settings the game drops", () => {
	test("settings for an item the robot does not hold", () => {
		expect(
			robot(
				'Class Scout\nName "A"\nItemAttributes { ItemName TF_WEAPON_PISTOL "damage bonus" 2 }'
			)
		).toEqual(["A: settings for tf_weapon_pistol, which it does not hold"]);
		expect(
			robot(
				'Class Engineer\nItemAttributes { ItemName TF_WEAPON_PISTOL "damage bonus" 2 }'
			)
		).toEqual([]);
		expect(
			robot(
				'Class Heavy\nItem "Fists of Steel"\nItemAttributes { ItemName "fists of steel" "damage bonus" 2 }'
			)
		).toEqual([]);
	});

	test("a name, an item or an empty value inside the attributes", () => {
		expect(
			robot(
				'Class Medic\nName "M"\nItemAttributes { Item "The Shortstop" "damage bonus " 2 "custom item model" ""a.mdl"" }'
			)
		).toEqual([
			'M: "damage bonus " has a space too many',
			"M: custom item model is empty",
			"M: a.mdl is empty",
			"M: Item The Shortstop inside ItemAttributes",
		]);
	});

	test("a weapon and the giant size beside the event block", () => {
		const events = (inside: string) =>
			`Class Soldier\nName "S"\nItem "Tomislav"\nItem "Steel Pipes"\nAttributes MiniBoss\nEventChangeAttributes { Default { ${inside} } }`;
		expect(robot(events("Skill Hard"))).toEqual([
			"S: Item tomislav beside EventChangeAttributes",
			"S: Attributes MiniBoss beside EventChangeAttributes",
		]);
		expect(robot(events("Item Tomislav\nAttributes MiniBoss"))).toEqual([]);
	});

	test("the name of another class, no name, and a giant of human size", () => {
		expect(robot("Class Pyro\nName Soldier")).toEqual([
			"Soldier: a pyro with the name of another class",
		]);
		expect(robot("Class heavy_steelfist")).toEqual([
			"TFBot: no name and Class heavy_steelfist",
		]);
		const giant =
			'Class Pyro\nName "Giant Pyro"\nCharacterAttributes { "override footstep sound set" 6 }';
		expect(robot(giant)).toEqual([
			"Giant Pyro: a giant without Attributes MiniBoss",
		]);
		expect(robot(`${giant}\nAttributes MiniBoss`)).toEqual([]);
	});

	test("no popfile has one", () => {
		const popfiles = FOLDERS.flatMap((folder) =>
			readdirSync(join(MVM, folder))
				.filter((file) => file.toLowerCase().endsWith(".pop"))
				.map((file) => ({
					name: file,
					text: readFileSync(join(MVM, folder, file), "latin1"),
				}))
		);
		expect(popfiles.length).toBeGreaterThan(900);
		const faults = popfiles.flatMap(({ name, text }) =>
			lostRobotSettings(text)
				.filter((fault) => !fault.endsWith(MEANT[name] ?? "\n"))
				.map((fault) => `${name}: ${fault}`)
		);
		expect(faults).toEqual([]);
	});
});
