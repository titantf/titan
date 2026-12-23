// The allow-list of missions sent in for review (#1490): what stock missions
// use passes; scripts, files, map inputs and unknown keys do not; and no
// value can break out of the file the server writes.
import { describe, expect, test } from "bun:test";

import { isPoolMap } from "../staff-map-pools";
import { block, type KvNode, pair, parseKv } from "./keyvalues";
import {
	type Bot,
	type Mission,
	type MissionEntry,
	newBot,
	newMission,
	newMissionEntry,
	newTank,
	newWave,
	newWaveSpawn,
	popFileName,
	type Tank,
	type Wave,
	type WaveSpawn,
} from "./mission";
import { checkMission } from "./mission-checks";
import { missionSafetyChecks, stockBase } from "./mission-safety";
import { exportPop } from "./pop-export";
import { importPop } from "./pop-import";

/** A mission from what stands in its WaveSchedule block. */
function schedule(body: string, head = "#base robot_giant.pop"): Mission {
	const read = importPop(`${head}\nWaveSchedule\n{\n${body}\n}\n`, {
		map: "mvm_decoy",
	});
	if (!read.ok) {
		throw new Error(read.error);
	}
	return read.mission;
}

const messages = (mission: Mission) =>
	missionSafetyChecks(mission).map((check) => check.message);

const spawn = (inner: string) =>
	`Wave { WaveSpawn { Name first Where spawnbot TotalCount 4 ${inner} } }`;
const bot = (inner: string) => spawn(`TFBot { Class Scout ${inner} }`);
const tank = (inner: string) => spawn(`Tank { Health 20000 ${inner} }`);

const STOCK = `
	StartingCurrency 400
	RespawnWaveTime 6
	CanBotsAttackWhileInSpawnRoom no
	Templates
	{
		T_Boss
		{
			Class Soldier
			Name "Major Crits"
			Skill Expert
			Attributes MiniBoss
			ItemAttributes
			{
				ItemName TF_WEAPON_ROCKETLAUNCHER
				"damage bonus" 1.5
				"Projectile speed increased" 0.65
			}
			CharacterAttributes { "move speed bonus" 0.5 "head scale" .7 }
		}
	}
	Mission
	{
		Objective DestroySentries
		Where spawnbot
		BeginAtWave 1
		TFBot { Template T_TFBot_SentryBuster }
	}
	Wave
	{
		StartWaveOutput { Target wave_start_relay Action Trigger }
		DoneOutput { Target wave_finished_relay Action Trigger }
		Checkpoint Yes
		Sound "music.mvm_start_wave"
		WaveSpawn
		{
			Name "wave 1 a"
			Where spawnbot
			TotalCount 10
			WaitBeforeStarting 5s
			FirstSpawnWarningSound "mvm/mvm_tank_horn.wav"
			Support Limited
			Squad
			{
				FormationSize 200
				TFBot { Class Heavy EventChangeAttributes { Default { Skill Hard } } }
				RandomChoice { TFBot { Class Medic } TFBot { Class Pyro } }
			}
		}
		WaveSpawn { Name t TotalCount 1 Tank { Health 20000 Speed 75 Skin 1 } }
	}
`;

describe("missionSafetyChecks", () => {
	test("a stock mission passes, and still does once written and read", () => {
		const mission = schedule(STOCK);
		expect(messages(mission)).toEqual([]);
		const again = importPop(exportPop(mission), { map: "mvm_decoy" });
		expect(again.ok && messages(again.mission)).toEqual([]);
	});

	test("a mission as the Mission Maker starts one passes", () => {
		const wave = newWave();
		const first = { ...newWaveSpawn(), spawner: newBot() };
		const mission = { ...newMission(), waves: [{ ...wave, spawns: [first] }] };
		expect(messages(mission)).toEqual([]);
	});

	const REFUSED: [name: string, mission: Mission, says: string][] = [
		["LuaScript", schedule('LuaScript "print(1)"'), "cannot run scripts"],
		[
			"LuaScriptFile in any case",
			schedule('luascriptfile "scripts/x.lua"'),
			"cannot run scripts",
		],
		["CustomUpgradesFile", schedule('CustomUpgradesFile "x.txt"'), "upgrades"],
		["CustomNavFile", schedule('CustomNavFile "x.nav"'), "navigation"],
		[
			"PointTemplates",
			schedule("PointTemplates { a { logic_auto { origin 0 } } }"),
			"cannot spawn things",
		],
		[
			"SpawnTemplate on a robot",
			schedule(bot("SpawnTemplate boom")),
			"cannot spawn things",
		],
		[
			"SpawnTemplate on a tank",
			schedule(tank("SpawnTemplate { Name boom }")),
			"cannot spawn things",
		],
		[
			"InitWaveOutput",
			schedule("Wave { InitWaveOutput { Target a Action Kill } }"),
			"cannot control the map",
		],
		[
			"a wave output on another target",
			schedule("Wave { StartWaveOutput { Target boss Action Kill } }"),
			"cannot control the map",
		],
		[
			"a relay with a parameter",
			schedule(
				"Wave { DoneOutput { Target wave_finished_relay Action Trigger Param 1 } }"
			),
			"cannot control the map",
		],
		[
			"a WaveSpawn output",
			schedule(spawn("FirstSpawnOutput { Target a Action Trigger }")),
			"cannot control the map",
		],
		[
			"a tank output",
			schedule(tank("OnKilledOutput { Target a Action Trigger }")),
			"cannot control the map",
		],
		[
			"MissionUnloadOutput",
			schedule("MissionUnloadOutput { Target a Action Kill }"),
			"cannot control the map",
		],
		[
			"connections",
			schedule(bot('connections { OnSpawn "x" }')),
			"cannot control the map",
		],
		["PrecacheModel", schedule('PrecacheModel "a.mdl"'), "cannot load files"],
		["PreloadSound", schedule('PreloadSound "a.wav"'), "cannot load files"],
		["an unknown key", schedule("BluVelocity 5"), "not a key"],
		["__proto__", schedule("__proto__ 5"), "not a key"],
		["constructor", schedule(bot("constructor 5")), "not a key"],
		[
			"a dangerous attribute",
			schedule(bot('CharacterAttributes { "fire input on hit" "a^Kill" }')),
			"attribute",
		],
		[
			"an attribute that is no number",
			schedule(bot('CharacterAttributes { "damage bonus" "models/x.mdl" }')),
			"must be a number",
		],
		["a number that is none", schedule(spawn("MaxActive abc")), "a number"],
		["a skill that is none", schedule(bot("Skill Godlike")), "must be one of"],
		[
			"a path out of the sound folder",
			schedule('Wave { Sound "../../cfg/server.cfg" }'),
			"sound",
		],
		["a backslash", schedule('Wave { Description "a\\b" }'), "backslash"],
		["a line break", schedule('Wave { Description "a\nb" }'), "line breaks"],
		["other letters", schedule(bot('Name "Größe"')), "English letters"],
		["a value for a block", schedule(spawn("Squad 1")), "must be a block"],
		["a block for a value", schedule(bot("Tag { a b }")), "not a block"],
		[
			"another #base file",
			schedule("StartingCurrency 1", "#base ../secret.pop"),
			"only robot_standard.pop and robot_giant.pop",
		],
		[
			"#include",
			schedule("StartingCurrency 1", "#include mine.pop"),
			"template file",
		],
	];
	for (const [name, mission, says] of REFUSED) {
		test(`refuses ${name}`, () => {
			const found = missionSafetyChecks(mission);
			expect(found.map((check) => check.message).join("\n")).toContain(says);
			expect(found.every((check) => check.level === "error")).toBe(true);
		});
	}

	test("says where: the wave, the group and the template", () => {
		const mission = schedule(
			`Templates { T_Bad { LuaScript x } } ${STOCK.slice(STOCK.indexOf("\tMission"))} ${bot("LuaScript x")}`
		);
		const found = messages(mission);
		expect(found).toHaveLength(2);
		expect(found[0]).toStartWith("Template T_Bad: LuaScript is not allowed");
		expect(found[1]).toStartWith("Wave 2, first: LuaScript is not allowed");
	});

	test("refuses a mission too deep or too big to walk", () => {
		const deep = "a { ".repeat(5000) + "} ".repeat(5000);
		expect(messages(schedule(deep))).toEqual([
			"Mission settings: blocks are nested too deep",
		]);
		const many = messages(schedule("a b ".repeat(20_001)));
		expect(many).toEqual(["Mission settings: the mission has too many lines"]);
		const waves = messages(schedule("Wave { } ".repeat(101)));
		expect(waves).toEqual([
			"Mission settings: a mission has 100 waves at most",
		]);
	});

	test("stops after 50 problems", () => {
		const mission = schedule("LuaScript x ".repeat(200));
		expect(missionSafetyChecks(mission)).toHaveLength(50);
	});
});

describe("what the server writes", () => {
	/** Every key of a file, all levels. */
	const keys = (nodes: readonly KvNode[]): string[] =>
		nodes.flatMap((node) => [
			node.key,
			...(typeof node.value === "string" ? [] : keys(node.value)),
		]);

	test("a name cannot add keys", () => {
		const evil = 'x" } LuaScript "os.exit()';
		const mission: Mission = {
			...newMission(),
			extra: [pair("Description", evil)],
			waves: [
				{
					...newWave(),
					spawns: [
						{
							...newWaveSpawn(),
							name: evil,
							spawner: { ...newBot(), name: evil },
						},
					],
				},
			],
		};
		// Refused here, and harmless even without the check: one quoted word.
		expect(messages(mission).join("\n")).toContain("without quotes");
		const read = parseKv(exportPop(mission));
		expect(read.ok && keys(read.file.nodes)).not.toContain("LuaScript");
	});

	const wave = (over: Partial<Wave>): Mission => ({
		...newMission(),
		waves: [{ ...newWave(), ...over }],
	});
	const group = (over: Partial<WaveSpawn>) =>
		wave({ spawns: [{ ...newWaveSpawn(), ...over }] });
	const robot = (over: Partial<Bot>) =>
		group({ spawner: { ...newBot(), ...over } });
	const boss = (over: Partial<Tank>) =>
		group({ spawner: { ...newTank(), ...over } });
	const support = (over: Partial<MissionEntry>): Mission => ({
		...newMission(),
		missions: [{ ...newMissionEntry(), ...over }],
	});
	const template = (name: string, value: string): Mission => ({
		...newMission(),
		templates: [block(name, [pair("Name", value)])],
	});
	const attribute = (name: string, value: string) =>
		robot({ characterAttributes: [{ id: "row", name, value }] });

	/** Every place of a mission that takes what the maker typed. */
	const FIELDS: [field: string, make: (typed: string) => Mission][] = [
		["#base", (x) => ({ ...newMission(), bases: [x] })],
		["starting money", (x) => ({ ...newMission(), startingCurrency: x })],
		["template name", (x) => template(x, "Mine")],
		["template value", (x) => template("T_Mine", x)],
		["wave wait", (x) => wave({ waitWhenDone: x })],
		["wave description", (x) => wave({ extra: [pair("Description", x)] })],
		["wave sound", (x) => wave({ extra: [pair("Sound", x)] })],
		["wave key", (x) => wave({ extra: [pair(x, "1")] })],
		["group name", (x) => group({ name: x })],
		["group spawn point", (x) => group({ where: [x] })],
		["group wait for spawned", (x) => group({ waitForAllSpawned: x })],
		["group wait for dead", (x) => group({ waitForAllDead: x })],
		["group count", (x) => group({ totalCount: x })],
		["robot name", (x) => robot({ name: x })],
		["robot template", (x) => robot({ template: x })],
		["robot icon", (x) => robot({ classIcon: x })],
		["robot flag", (x) => robot({ attributes: [x] })],
		["robot health", (x) => robot({ health: x })],
		["robot tag", (x) => robot({ extra: [pair("Tag", x)] })],
		["robot item", (x) => robot({ items: [x] })],
		[
			"item with attributes",
			(x) => robot({ itemAttributes: [{ attributes: [], id: "a", item: x }] }),
		],
		["attribute name", (x) => attribute(x, "1")],
		["attribute value", (x) => attribute("damage bonus", x)],
		["tank name", (x) => boss({ name: x })],
		["tank path", (x) => boss({ startNode: x })],
		["tank speed", (x) => boss({ speed: x })],
		["support spawn point", (x) => support({ where: [x] })],
		["support cooldown", (x) => support({ cooldownTime: x })],
	];
	const TYPED = ['x" } LuaScript "a', "x\nLuaScript a", "x\\"];
	for (const [field, make] of FIELDS) {
		test(`nothing gets out of the field: ${field}`, () => {
			for (const typed of TYPED) {
				const mission = make(typed);
				expect(messages(mission)).not.toEqual([]);
				const read = parseKv(exportPop(mission));
				expect(read.ok && keys(read.file.nodes)).not.toContain("LuaScript");
			}
		});
	}

	test("signs of the format stay part of the text", () => {
		const name = "{ a } // b; [$X360]";
		const mission = group({ name });
		expect(messages(mission)).toEqual([]);
		const again = importPop(exportPop(mission), { map: "mvm_decoy" });
		expect(again.ok && again.mission.waves[0]?.spawns[0]?.name).toBe(name);
	});

	test("the file name has letters, digits and _ only", () => {
		const name = '../../cfg/x"; quit; "';
		const file = popFileName({ map: "mvm_decoy", name });
		expect(file).toBe("mvm_decoy_cfg_x_quit.pop");
		expect(isPoolMap(file.replace(".pop", ""))).toBe(true);
	});

	test("the stock template files, in any case", () => {
		expect(stockBase(" Robot_Giant.pop ")).toBe("robot_giant.pop");
		expect(stockBase("robot_gatebot.pop")).toBeNull();
	});

	test("a key named __proto__ is kept, not run", () => {
		const mission = schedule("__proto__ { a b }");
		expect(mission.extra.map((node) => node.key)).toEqual(["__proto__"]);
		expect(checkMission(mission).length).toBeGreaterThan(0);
	});
});
