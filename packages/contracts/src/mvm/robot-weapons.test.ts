import { describe, expect, test } from "bun:test";

import type { BookWeapon, WeaponBook } from "./robot-loadout";
import { robotsOf, robotsText, waveText } from "./robot-weapon-rows";
import { type MissionRobot, readMissionWeapons } from "./robot-weapons";

const weapon = (
	id: number,
	entity: string,
	slot: BookWeapon["slot"],
	cls: "medic" | "soldier",
	isStock = false
): BookWeapon => ({
	entity,
	id,
	slot,
	slots: { [cls]: slot },
	stock: isStock ? [cls] : [],
});
const BOOK: WeaponBook = new Map([
	[
		"rocket launcher",
		weapon(18, "tf_weapon_rocketlauncher", "primary", "soldier", true),
	],
	[
		"shotgun",
		weapon(10, "tf_weapon_shotgun_soldier", "secondary", "soldier", true),
	],
	["shovel", weapon(6, "tf_weapon_shovel", "melee", "soldier", true)],
	[
		"the black box",
		weapon(228, "tf_weapon_rocketlauncher", "primary", "soldier"),
	],
	[
		"the buff banner",
		weapon(129, "tf_weapon_buff_item", "secondary", "soldier"),
	],
	[
		"syringe gun",
		weapon(17, "tf_weapon_syringegun_medic", "primary", "medic", true),
	],
	["medi gun", weapon(29, "tf_weapon_medigun", "secondary", "medic", true)],
]);

const read = (body: string, files: [string, string][] = []) => {
	const found = readMissionWeapons(body, {
		book: BOOK,
		files: new Map(files),
		shipped: new Map(),
	});
	if (!found) {
		throw new Error("not read");
	}
	return found;
};
const robots = (bot: string, more = "") =>
	read(`WaveSchedule { ${more} Wave { WaveSpawn { TFBot { ${bot} } } } }`)
		.robots;

describe("a robot", () => {
	test("fights with its class's stock weapon unless told otherwise", () => {
		expect(robots("Class Soldier")[0]?.weapons).toEqual([
			{ attributes: [], id: 18, use: "main" },
		]);
		expect(robots("Class Medic")[0]?.weapons).toEqual([
			{ attributes: [], id: 29, use: "main" },
		]);
	});

	test("carries what it is given, with the mission's stats", () => {
		const [robot] = robots(`Class Soldier Name "Big One" Attributes MiniBoss
			Item "The Black Box" Item "The Buff Banner"
			ItemAttributes { ItemName "The Black Box" "damage bonus" 1.5 }`);
		expect(robot).toMatchObject({
			cls: "soldier",
			giant: true,
			name: "Big One",
			waves: [1],
		});
		expect(robot?.weapons).toEqual([
			{ attributes: [["damage bonus", "1.5"]], id: 228, use: "main" },
			{ attributes: [], id: 129, use: "beside" },
		]);
	});

	test("fights with the slot its limit leaves", () => {
		expect(
			robots("Class Soldier WeaponRestrictions MeleeOnly")[0]?.weapons
		).toEqual([{ attributes: [], id: 6, use: "main" }]);
	});

	test("takes a template first and its own settings last", () => {
		const templates = `Templates {
			T_Base { Class Soldier Name Base Item "The Black Box" }
			T_Named { Template T_Base Name Named }
		}`;
		const [robot] = robots("Template T_Named", templates);
		expect(robot?.name).toBe("Named");
		expect(robot?.weapons[0]?.id).toBe(228);
	});

	test("gets other weapons later through an event", () => {
		const [robot] = robots(`Class Soldier EventChangeAttributes {
			Default { WeaponRestrictions MeleeOnly }
			Gate { Item "The Black Box" }
		}`);
		expect(robot?.weapons.map(({ id, use }) => [id, use])).toEqual([
			[6, "main"],
			[228, "later"],
		]);
	});

	test("holds a weapon the mission made itself, by its own name", () => {
		const custom = `CustomWeapon { Boomer {
			OriginalItemName "The Black Box" "damage bonus" 2
		} }`;
		expect(robots("Class Soldier Item Boomer", custom)[0]?.weapons).toEqual([
			{
				attributes: [["damage bonus", "2"]],
				id: 228,
				title: "Boomer",
				use: "main",
			},
		]);
	});
});

describe("a mission", () => {
	test("says which names have no weapon, template or file", () => {
		const found = read(`#base not_here.pop
			WaveSchedule { Wave { WaveSpawn {
				TFBot { Class Soldier Item "A Hat" }
				TFBot { Template T_Gone Class Medic }
			} } }`);
		expect(found.others).toEqual(["A Hat"]);
		expect(found.missingTemplates).toEqual(["T_Gone"]);
		expect(found.missingBases).toHaveLength(1);
		expect(found.robots[0]?.weapons[0]?.id).toBe(18);
	});

	test("joins the waves of the same robot and marks Sentry Busters", () => {
		const bot = "TFBot { Class Soldier }";
		const found = read(`WaveSchedule {
			Mission { Objective DestroySentries BeginAtWave 2 RunForThisManyWaves 2 ${bot} }
			Wave { WaveSpawn { ${bot} } } Wave { } Wave { WaveSpawn { Squad { ${bot} } } }
		}`);
		expect(found.robots.map(({ buster, waves }) => [buster, waves])).toEqual([
			[true, [2, 3]],
			[false, [1, 3]],
		]);
	});
});

test("robots are written in short and read back the same", () => {
	const robot: MissionRobot = {
		buster: false,
		cls: "soldier",
		giant: true,
		name: "50% | off; now",
		waves: [1, 2, 3, 5],
		weapons: [
			{
				attributes: [
					["damage bonus", "1.5"],
					["no such; stat", "a=b"],
				],
				id: 228,
				title: "Boom=er",
				use: "main",
			},
			{ attributes: [], id: 129, use: "beside" },
			{ attributes: [], id: 6, use: "later" },
		],
	};
	const text = robotsText([robot]);
	expect(text.startsWith("1-3 5|giant soldier|")).toBe(true);
	expect(robotsOf(text)).toEqual([robot]);
	expect(waveText([])).toBe("");
});
