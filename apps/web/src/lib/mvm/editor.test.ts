import { describe, expect, test } from "bun:test";

import { ATTRIBUTES } from "@hype/contracts/mvm/catalog/attributes";

import { attributeInput, attributeStart } from "./attribute-names";
import {
	BOT_ATTRIBUTES,
	type Mission,
	newBot,
	newMission,
	newTank,
	newWaveSpawn,
	type RawSpawner,
	withNewIds,
} from "./mission";
import { checkMission } from "./mission-checks";
import { clamp, numberOf, numberText, stepText } from "./numbers";
import { exportPop } from "./pop-export";
import { importPop } from "./pop-import";
import { insertAfter, keyPlace, moveItem } from "./reorder";
import { FLAG_GROUPS } from "./robot-flags";
import {
	classBot,
	swapRobot,
	templateBot,
	withStockBases,
} from "./robot-picks";
import { classOf, faceKey, faceOf, READY_ROBOTS, robotLabel } from "./robots";
import {
	addMember,
	facesOf,
	groupOf,
	membersOf,
	onlyMember,
	regroup,
	repeatMember,
	setMember,
	tallyFaces,
} from "./squad";
import { stockWeaponIndex, stockWeaponName } from "./stock-weapons";

const POP = `#base robot_giant.pop
#base robot_standard.pop
WaveSchedule
{
	StartingCurrency 800
	CanBotsAttackWhileInSpawnRoom no
	Wave
	{
		WaitWhenDone 65
		Checkpoint 1
		WaveSpawn
		{
			Name first
			Where spawnbot
			TotalCount 10
			MaxActive 5
			SpawnCount 5
			TotalCurrency 100
			Squad
			{
				FormationSize 120
				TFBot
				{
					Template T_TFBot_Giant_Soldier
					Attributes AlwaysCrit
				}
				TFBot
				{
					Class Medic
					Name "Quick Medic"
					Tag guard
				}
				ShouldPreserveSquad 1
			}
		}
		WaveSpawn
		{
			Name second
			WaitForAllDead first
			TotalCount 1
			TotalCurrency 200
			Tank
			{
				Health 15000
				Speed 75
				Name tankboss
				StartingPathTrackNode boss_path_1
			}
		}
	}
	Wave
	{
		WaitWhenDone 30
		WaveSpawn
		{
			Name third
			Where spawnbot_left
			TotalCount 4
			RandomChoice
			{
				TFBot
				{
					Class Scout
				}
				TFBot
				{
					Class Pyro
				}
			}
		}
	}
}
`;

function read(source: string): Mission {
	const result = importPop(source, { fileName: "mvm_decoy_test.pop", map: "" });
	if (!result.ok) {
		throw new Error(result.error);
	}
	return result.mission;
}

function squadOf(mission: Mission): RawSpawner {
	const spawner = mission.waves[0]?.spawns[0]?.spawner;
	if (spawner?.kind !== "raw") {
		throw new Error("The first spawn is not a squad");
	}
	return spawner;
}

const names = (mission: Mission) =>
	mission.waves.map((wave) => wave.spawns.map((spawn) => spawn.name));

describe("reorder", () => {
	test("moves an item, and keeps the list whole past its ends", () => {
		expect(moveItem(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
		expect(moveItem(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
		expect(moveItem(["a", "b", "c"], 1, 9)).toEqual(["a", "c", "b"]);
		expect(moveItem(["a", "b", "c"], 1, -4)).toEqual(["b", "a", "c"]);
		expect(moveItem(["a", "b"], 5, 0)).toEqual(["a", "b"]);
	});

	test("puts a copy right after its original", () => {
		expect(insertAfter(["a", "b"], 0, "a2")).toEqual(["a", "a2", "b"]);
	});

	test("arrow keys, Home and End name the new place", () => {
		expect(keyPlace("ArrowRight", 0, 3)).toBe(1);
		expect(keyPlace("ArrowUp", 1, 3)).toBe(0);
		expect(keyPlace("End", 0, 3)).toBe(2);
		expect(keyPlace("Home", 2, 3)).toBe(0);
		expect(keyPlace("ArrowLeft", 0, 3)).toBeNull();
		expect(keyPlace("ArrowDown", 2, 3)).toBeNull();
		expect(keyPlace("Enter", 1, 3)).toBeNull();
	});

	test("waves and squads in a new order come back from the .pop so", () => {
		const mission = read(POP);
		const [one, two] = mission.waves;
		if (!(one && two)) {
			throw new Error("Two waves expected");
		}
		// A squad that waits for another is put after it, wherever it stood.
		const free = one.spawns.map((spawn) => ({ ...spawn, waitForAllDead: "" }));
		const moved: Mission = {
			...mission,
			waves: moveItem([{ ...one, spawns: moveItem(free, 1, 0) }, two], 1, 0),
		};
		const text = exportPop(moved);
		const back = read(text);
		expect(names(back)).toEqual([["third"], ["second", "first"]]);
		expect(exportPop(back)).toBe(text);
	});

	test("moving there and back leaves the file as it was", () => {
		const mission = read(POP);
		const there = moveItem(mission.waves, 0, 1);
		expect(exportPop({ ...mission, waves: moveItem(there, 1, 0) })).toBe(
			exportPop(mission)
		);
	});
});

describe("round trip", () => {
	test("an imported file exports to itself, and so does its saved draft", () => {
		const text = exportPop(read(POP));
		expect(exportPop(read(text))).toBe(text);
		const draft: Mission = JSON.parse(JSON.stringify(read(POP)));
		expect(exportPop(draft)).toBe(text);
		expect(exportPop(withNewIds(draft))).toBe(text);
	});

	test("showing a squad changes nothing in it", () => {
		const mission = read(POP);
		const before = exportPop(mission);
		membersOf(squadOf(mission));
		facesOf(squadOf(mission));
		expect(exportPop(mission)).toBe(before);
	});
});

describe("squads", () => {
	test("show each robot with its class", () => {
		const faces = facesOf(squadOf(read(POP)));
		expect(faces.map((face) => face.look)).toEqual(["soldier", "medic"]);
		expect(faces.map((face) => face.giant)).toEqual([true, false]);
		expect(faces[1]?.label).toBe("Quick Medic");
	});

	test("a change to one robot keeps the rest of the block", () => {
		const squad = squadOf(read(POP));
		const [, medic] = membersOf(squad);
		if (medic?.robot.kind !== "bot") {
			throw new Error("The second robot is not a bot");
		}
		const next = setMember(squad, medic.at, { ...medic.robot, health: "900" });
		const text = exportPop({
			...newMission(),
			waves: [
				{
					checkpoint: false,
					extra: [],
					id: "w",
					relays: false,
					spawns: [{ ...newWaveSpawn(), spawner: next }],
					waitWhenDone: "",
				},
			],
		});
		for (const kept of [
			"FormationSize 120",
			"ShouldPreserveSquad 1",
			"Tag guard",
			"Template T_TFBot_Giant_Soldier",
			"Health 900",
		]) {
			expect(text).toContain(kept);
		}
	});

	test("robots are added after the last one, copied and taken out", () => {
		const squad = squadOf(read(POP));
		const more = addMember(squad, { ...newBot(), botClass: "Spy" });
		expect(facesOf(more).map((face) => face.look)).toEqual([
			"soldier",
			"medic",
			"spy",
		]);
		const first = membersOf(more)[0]?.at ?? -1;
		expect(facesOf(repeatMember(more, first))).toHaveLength(4);
		expect(facesOf(setMember(more, first, null)).map((f) => f.look)).toEqual([
			"medic",
			"spy",
		]);
	});

	test("reads the same ids each time, so a field keeps its focus", () => {
		const squad = squadOf(read(POP));
		expect(membersOf(squad)).toEqual(membersOf(squad));
	});

	test("one robot becomes a group and comes back the same", () => {
		const bot = { ...newBot(), items: ["The Black Box"] };
		const group = regroup(groupOf(bot, "Squad"), "RandomChoice");
		expect(group.node.key).toBe("RandomChoice");
		expect(onlyMember(group)).toMatchObject({
			botClass: "Scout",
			items: ["The Black Box"],
		});
		expect(onlyMember(squadOf(read(POP)))).toBeNull();
	});
});

describe("a wave's pictures", () => {
	test("count each kind of robot once", () => {
		const [wave] = read(POP).waves;
		const tally = tallyFaces(wave?.spawns ?? []);
		expect(tally.map(({ count, face }) => [face.look, count])).toEqual([
			["soldier", 5],
			["medic", 5],
			["tank", 1],
		]);
	});

	test("give no number for robots picked by chance", () => {
		const [, wave] = read(POP).waves;
		expect(tallyFaces(wave?.spawns ?? []).map((entry) => entry.count)).toEqual([
			null,
			null,
		]);
	});
});

describe("picking a robot", () => {
	test("the same class keeps what was set, another class starts clean", () => {
		const old = { ...newBot(), health: "300", items: ["Bonk Helm"] };
		const fast = swapRobot(old, templateBot("T_TFBot_Giant_Scout_Fast"));
		expect(fast).toMatchObject({
			botClass: "",
			health: "300",
			id: old.id,
			items: ["Bonk Helm"],
			template: "T_TFBot_Giant_Scout_Fast",
		});
		expect(swapRobot(old, classBot("Spy"))).toMatchObject({
			botClass: "Spy",
			health: "",
			id: old.id,
			items: [],
		});
		expect(swapRobot(old, newTank())).toMatchObject({
			id: old.id,
			kind: "tank",
		});
	});

	test("a robot from TF2's files brings the files it is read from", () => {
		const before: Mission = { ...newMission(), bases: ["other.pop"] };
		const pick = (template: string): Mission => ({
			...before,
			waves: before.waves.map((wave) => ({
				...wave,
				spawns: wave.spawns.map((spawn) => ({
					...spawn,
					spawner: groupOf(templateBot(template), "Squad"),
				})),
			})),
		});
		const giant = pick("T_TFBot_Giant_Soldier");
		expect(withStockBases(before, giant).bases).toEqual([
			"robot_standard.pop",
			"robot_giant.pop",
			"other.pop",
		]);
		const own = pick("My_Robot");
		expect(withStockBases(before, own)).toBe(own);
		// Switched off by hand afterwards: it stays off.
		expect(withStockBases(giant, { ...giant, name: "x" }).bases).toEqual([
			"other.pop",
		]);
	});
});

describe("robots", () => {
	test("every stock robot has a class and a label", () => {
		expect(READY_ROBOTS.length).toBeGreaterThan(70);
		for (const robot of READY_ROBOTS) {
			expect(robot.label.trim()).not.toBe("");
		}
		const label = (template: string) =>
			READY_ROBOTS.find((robot) => robot.template === template)?.label;
		expect(label("T_TFBot_Giant_Soldier_RocketPush")).toBe(
			"Giant Soldier: Rocket Push"
		);
		expect(label("T_TFBot_SentryBuster")).toBe("Sentry Buster");
		expect(label("T_TFBot_Giant_Boxing_Heavy")).toBe("Giant Heavy: Boxing");
	});

	test("the class comes from the mission's own template first", () => {
		const bot = {
			...newBot(),
			botClass: "" as const,
			template: "Boss_Soldier",
		};
		expect(classOf(bot)).toBe("Soldier");
		expect(
			classOf(bot, [
				{ key: "boss_soldier", value: [{ key: "Class", value: "Pyro" }] },
			])
		).toBe("Pyro");
	});

	test("names a robot by its name, template or class", () => {
		expect(robotLabel({ ...newBot(), name: "Captain" })).toBe("Captain");
		expect(robotLabel({ ...newBot(), scale: "1.75" })).toBe("Giant Scout");
		expect(faceOf(newTank()).look).toBe("tank");
	});

	test("shows a robot with the picture TF2 has for it", () => {
		const iconOf = (name: string, templates: Mission["templates"] = []) =>
			faceOf(templateBot(name), templates).icon;
		expect(iconOf("T_TFBot_Demoman_Knight")).toBe("demoknight");
		expect(iconOf("T_TFBot_Demoman")).toBeUndefined();
		expect(iconOf("T_TFBot_SentryBuster")).toBe("sentry_buster");
		expect(
			faceOf({ ...newBot(), classIcon: "scout_stun_giant_armored" }).icon
		).toBe("scout_stun_armored");
		const own = [
			{
				key: "T_Chief",
				value: [{ key: "Template", value: "T_TFBot_Giant_Soldier_Crit" }],
			},
			{ key: "T_Loop", value: [{ key: "Template", value: "T_Loop" }] },
		];
		expect(iconOf("T_Chief", own)).toBe("soldier_crit");
		expect(iconOf("T_Loop", own)).toBeUndefined();
	});

	test("robots with pictures of their own are counted apart", () => {
		const keys = READY_ROBOTS.map(({ template }) =>
			faceKey(faceOf(templateBot(template)))
		);
		expect(new Set(keys).size).toBeGreaterThan(40);
	});

	test("every stock flag is offered once", () => {
		const flags = FLAG_GROUPS.flatMap((group) =>
			group.flags.map((entry) => entry.flag)
		);
		expect([...flags].sort()).toEqual([...BOT_ATTRIBUTES].sort());
	});

	test("stock weapons have their schema names", () => {
		expect(stockWeaponName(18)).toBe("TF_WEAPON_ROCKETLAUNCHER");
		expect(stockWeaponName(29)).toBe("TF_WEAPON_MEDIGUN");
		expect(stockWeaponName(31)).toBeNull();
		expect(stockWeaponIndex("tf_weapon_minigun")).toBe(15);
		expect(stockWeaponIndex("The Black Box")).toBeNull();
	});
});

describe("numbers", () => {
	test("steps from what is written, or from the game's own number", () => {
		expect(stepText("0.3", -1, { min: 0, step: 0.1 })).toBe("0.2");
		expect(stepText("", 1, { step: 5 }, 100)).toBe("105");
		expect(stepText("0", -1, { min: 0 })).toBe("0");
	});

	test("reads and writes plain numbers", () => {
		expect(numberOf(" 12 ")).toBe(12);
		expect(numberOf("")).toBeNull();
		expect(numberOf("abc")).toBeNull();
		expect(numberText(0.1 + 0.2)).toBe("0.3");
		expect(clamp(9, { max: 4 })).toBe(4);
	});

	test("each listed attribute starts inside its own range", () => {
		const unset = ATTRIBUTES.filter(
			({ kind, name }) =>
				kind !== "cond" &&
				kind !== "text" &&
				numberOf(attributeStart(name)) === null
		);
		expect(unset).toEqual([]);
		expect(attributeInput("cancel falling damage").kind).toBe("switch");
		expect(attributeStart("crit mod disabled")).toBe("0");
		expect(attributeInput("damage bonus").kind).toBe("times");
		expect(attributeInput("rocket specialist")).toMatchObject({
			max: 4,
			min: 1,
		});
	});
});

test("a check names the wave and the squad it is about", () => {
	const mission = newMission();
	const [wave] = mission.waves;
	const [spawn] = wave?.spawns ?? [];
	if (!(wave && spawn)) {
		throw new Error("A new mission has a wave with a squad");
	}
	spawn.where = [];
	const [check] = checkMission(mission);
	expect(check).toMatchObject({
		detail: "pick at least one spawn point",
		message: "Wave 1, Spawn 1: pick at least one spawn point",
		spawnId: spawn.id,
		waveId: wave.id,
	});
});
