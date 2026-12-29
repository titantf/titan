import { describe, expect, test } from "bun:test";

import { withFix } from "./check-fix";
import {
	type Bot,
	type Mission,
	newBot,
	newMission,
	newMissionEntry,
	newWave,
	newWaveSpawn,
	type WaveSpawn,
} from "./mission";
import { type Check, checkMission } from "./mission-checks";
import { importPop } from "./pop-import";

/** A new mission whose only squad has these settings. */
const withSquad = (patch: Partial<WaveSpawn>): Mission => ({
	...newMission(),
	waves: [{ ...newWave(), spawns: [{ ...newWaveSpawn(), ...patch }] }],
});

const withRobot = (patch: Partial<Bot>): Mission =>
	withSquad({ spawner: { ...newBot(), ...patch } });

const only = (mission: Mission): Check => {
	const [check, ...more] = checkMission(mission);
	expect(more).toEqual([]);
	if (!check) {
		throw new Error("The mission has no check");
	}
	return check;
};

describe("one tap fixes", () => {
	const cases: [string, Mission, string, string][] = [
		["no spawn point", withSquad({ where: [] }), "where", "Use spawnbot"],
		[
			"more together than at once",
			withSquad({ maxActive: "2" }),
			"maxActive",
			"Allow 4 at once",
		],
		[
			"more together than a server has room for",
			withSquad({ maxActive: "30", spawnCount: "40", totalCount: "440" }),
			"spawnCount",
			"22 at a time",
		],
		[
			"more together than the mission's own limit",
			{
				...withSquad({ maxActive: "30", spawnCount: "24", totalCount: "48" }),
				extra: [{ key: "RobotLimit", value: "12" }],
				needsRafmod: true,
			},
			"spawnCount",
			"12 at a time",
		],
		[
			"a smaller last group",
			withSquad({ totalCount: "10" }),
			"totalCount",
			"Send 12",
		],
		[
			"a number with text behind it",
			withSquad({ totalCurrency: "100abc" }),
			"totalCurrency",
			"Use 100",
		],
		[
			"text for a number the game knows itself",
			withRobot({ health: "lots" }),
			"health",
			"Leave it out",
		],
		["a size with text", withRobot({ scale: "1.5x" }), "scale", "Use 1.5"],
		[
			"one of TF2's templates without its files",
			{ ...withRobot({ template: "T_TFBot_Giant_Scout" }), bases: [] },
			"spawner",
			"Read TF2's robot files",
		],
		[
			"a key the game does not have",
			withSquad({ extra: [{ key: "NoSuchKey", value: "1" }] }),
			"extra",
			"Needs Rafmod",
		],
	];
	for (const [name, mission, field, label] of cases) {
		test(`put right ${name}`, () => {
			const check = only(mission);
			expect(check).toMatchObject({ field, fix: { label } });
			if (check.fix) {
				expect(checkMission(withFix(mission, check, check.fix))).toEqual([]);
			}
		});
	}

	test("leave every other wave and support mission as it is", () => {
		const first = withRobot({ health: "lots" });
		const entry = newMissionEntry();
		const mission: Mission = {
			...first,
			missions: [entry],
			waves: [...first.waves, newWave()],
		};
		const check = only(mission);
		const next = check.fix ? withFix(mission, check, check.fix) : mission;
		expect(next.waves[0]?.spawns[0]?.spawner).toMatchObject({ health: "" });
		expect(next.waves[1]).toBe(mission.waves[1] as Mission["waves"][number]);
		expect(next.missions).toBe(mission.missions);
	});

	test("reach the robot of a support mission", () => {
		const entry = {
			...newMissionEntry(),
			spawner: { ...newBot(), health: "5hp" },
		};
		const mission = { ...newMission(), missions: [entry, newMissionEntry()] };
		const check = only(mission);
		const next = check.fix ? withFix(mission, check, check.fix) : mission;
		expect(checkMission(next)).toEqual([]);
		expect(next.missions[1]).toBe(
			mission.missions[1] as Mission["missions"][number]
		);
	});

	test("are not offered where the value has to be picked", () => {
		expect(only(withSquad({ spawner: null })).fix).toBeUndefined();
		expect(only(withSquad({ totalCount: "many" })).fix).toBeUndefined();
	});
});

describe("spawners the editor has no card for", () => {
	const checksOf = (wave: string) => {
		const read = importPop(`WaveSchedule { Wave { ${wave} } }`, {
			map: "mvm_decoy",
		});
		if (!read.ok) {
			throw new Error(read.error);
		}
		return checkMission(read.mission).map(({ message }) => message);
	};

	for (const spawner of [
		"PointTemplate { Name barrels }",
		"HalloweenBoss { BossType HHH }",
		"SentryGun { Level 3 }",
		"BotNPC { Health 100 }",
	]) {
		test(`${spawner.split(" ")[0]} counts as something to spawn`, () => {
			expect(
				checksOf(`WaveSpawn { Where spawnbot TotalCount 1 ${spawner} }`)
			).toEqual([]);
		});
	}

	test("a wave that only sends a boss sends something", () => {
		expect(checksOf("HalloweenBoss { BossType HHH }")).toEqual([]);
	});

	test("nothing at all is still a problem", () => {
		expect(checksOf("WaveSpawn { TotalCount 1 }")).toEqual([
			"Wave 1, Spawn 1: add a robot or a tank to spawn",
		]);
		expect(checksOf("WaitWhenDone 10")).toEqual(["Wave 1: sends nothing yet"]);
	});
});
