import { describe, expect, test } from "bun:test";

import { withFix } from "./check-fix";
import type { Mission } from "./mission";
import { checkMission } from "./mission-checks";
import { importPop } from "./pop-import";

function missionOf(body: string, base = "#base robot_standard.pop"): Mission {
	const read = importPop(`${base}\nWaveSchedule\n{\n${body}\n}`, {
		map: "mvm_decoy",
	});
	if (!read.ok) {
		throw new Error(read.error);
	}
	return read.mission;
}

const messagesOf = (body: string, base?: string) =>
	checkMission(missionOf(body, base)).map(({ message }) => message);

/** A squad of one scout with these lines. */
const squad = (lines: string) =>
	`WaveSpawn { Where spawnbot TotalCount 1 ${lines} TFBot { Class Scout } }`;

describe("waits", () => {
	test("for squads that are there, in any capitals, are fine", () => {
		expect(
			messagesOf(`Wave {
				${squad("Name first")}
				${squad("Name second WaitForAllDead FIRST")}
				${squad("WaitForAllSpawned second")}
			}`)
		).toEqual([]);
	});

	test("for a name no squad of the wave has do nothing", () => {
		const mission = missionOf(
			`Wave { ${squad("Name first")} } Wave { ${squad("WaitForAllDead first")} }`
		);
		const [check, ...more] = checkMission(mission);
		expect(more).toEqual([]);
		expect(check).toMatchObject({
			fix: { label: "Don't wait" },
			level: "warning",
			message:
				"Wave 2, Spawn 1: waits for “first”, but no squad of this wave has that name, so it does not wait",
		});
		if (check?.fix) {
			expect(checkMission(withFix(mission, check, check.fix))).toEqual([]);
		}
	});

	test("without an end are told, on every squad in the ring", () => {
		expect(
			messagesOf(`Wave {
				${squad("Name alone WaitForAllDead Alone")}
				${squad("Name one WaitForAllDead two")}
				${squad("Name two WaitForAllSpawned three")}
				${squad("Name three WaitForAllDead one")}
				${squad("Name late WaitForAllDead one")}
			}`)
		).toEqual([
			"Wave 1, alone: waits for its own name, “Alone”, so it never comes",
			"Wave 1, one: waits for “two”, which waits for this one, so neither comes",
			"Wave 1, two: waits for “three”, which waits for this one, so neither comes",
			"Wave 1, three: waits for “one”, which waits for this one, so neither comes",
		]);
	});

	test("for a squad that never comes stop the mission", () => {
		const levels = (body: string) =>
			checkMission(missionOf(`Wave { ${squad("Name main")} ${body} }`)).map(
				({ level }) => level
			);
		expect(levels(squad("Name alone WaitForAllDead alone"))).toEqual(["error"]);
		expect(levels(squad("Name alone WaitForAllDead alone Support 1"))).toEqual([
			"warning",
		]);
	});

	test("for a support squad that never runs out never end", () => {
		const wave = (support: string, waits: string) =>
			missionOf(`Wave {
				${squad("Name main")}
				${squad(`Name crowd Support ${support}`)}
				${squad(waits)}
			}`);
		const mission = wave("1", "WaitForAllDead Crowd");
		const [check, ...more] = checkMission(mission);
		expect(more).toEqual([]);
		expect(check).toMatchObject({
			fix: { label: "Don't wait" },
			level: "error",
			message:
				"Wave 1, Spawn 3: waits for “Crowd”, a support squad that never runs out, so it never comes",
		});
		if (check?.fix) {
			expect(checkMission(withFix(mission, check, check.fix))).toEqual([]);
		}
		expect(
			checkMission(wave("1", "WaitForAllDead Crowd Support 1"))
		).toMatchObject([{ level: "warning" }]);
		expect(checkMission(wave("Limited", "WaitForAllDead Crowd"))).toEqual([]);
	});

	test("are not judged where a template can bring the name", () => {
		const messages = messagesOf(
			`Wave { WaveSpawn { Template T_Squad } ${squad("WaitForAllDead boss")} }`
		);
		expect(messages.filter((text) => text.includes("waits"))).toEqual([]);
	});
});

describe("a wave with only support squads", () => {
	test("is won at once", () => {
		const mission = missionOf(
			`Wave { ${squad("Support 1")} ${squad("Support Limited")} }`
		);
		expect(checkMission(mission)).toMatchObject([
			{
				level: "error",
				message: "Wave 1: has only support squads, so it is won at once",
			},
		]);
	});

	test("is fine with a boss, or a template that can bring a squad", () => {
		expect(
			messagesOf(
				`Wave { HalloweenBoss { BossType HHH } ${squad("Support 1")} }`
			)
		).toEqual([]);
		const messages = messagesOf(
			`Wave { ${squad("Support 1 Template T_Squad")} }`
		);
		expect(messages.filter((text) => text.includes("won at once"))).toEqual([]);
	});
});

test("numbers the game reads in its own way", () => {
	expect(
		messagesOf(`
			StartingCurrency 4OO
			RespawnWaveTime soon
			Wave {
				WaitWhenDone 10s
				WaveSpawn { TotalCount 1 Tank { Health 20k Speed .5 } }
			}`)
	).toEqual([
		"Mission settings: Starting credits is “4OO”, which the game reads as 4",
		"Mission settings: Respawn time is “soon”, which the game reads as 0",
		"Wave 1, Spawn 1: Health is “20k”, which the game reads as 20",
	]);
});

describe("support missions", () => {
	const support = (lines: string) =>
		`Mission { Objective Sniper ${lines} TFBot { Class Sniper } } Wave { ${squad("")} }`;

	test("nobody gets to see", () => {
		expect(messagesOf(support("BeginAtWave 2"))).toEqual([
			"Support mission 1: has no spawn point, so nobody comes",
			"Support mission 1: starts at wave 2, but the last wave is 1, so nobody comes",
		]);
	});

	test("after the last wave of an endless mission do come", () => {
		expect(
			messagesOf(`IsEndless 1 ${support("Where spawnbot BeginAtWave 9")}`)
		).toEqual([]);
	});
});

describe("robots in a squad", () => {
	const group = `Wave { WaveSpawn { Where spawnbot TotalCount 2 Squad {
		TFBot { Class Medic }
		RandomChoice { TFBot { Name Nobody } TFBot { Template T_Mine } }
		TFBot { Template T_TFBot_Giant_Scout }
	} } }`;

	test("have a class or a template that is there", () => {
		const messages = messagesOf(
			`Templates { T_Mine { Class Spy } } ${group}`,
			"// no base file"
		);
		expect(messages).toEqual([
			"Wave 1, Spawn 1: a robot in this group has no class and no template",
			"Wave 1, Spawn 1: template T_TFBot_Giant_Scout is not in this mission's templates",
		]);
	});

	test("can use the templates of a base file, which we do not read here", () => {
		expect(messagesOf(group)).toEqual([
			"Wave 1, Spawn 1: a robot in this group has no class and no template",
		]);
	});
});
