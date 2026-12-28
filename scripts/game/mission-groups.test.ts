import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { groupsThatNeverCome } from "./mission-groups";

const MVM = join(import.meta.dir, "..", "..", "game", "custom", "mvm");
const FOLDERS = [
	"population",
	"population-community",
	"potato-memes/scripts/population",
];

/** Groups left as their author made them, with the reason. */
const LEFT_ALONE = new Set([
	// Eight tanks of 30,000 health in the last wave: letting them in would change the mission.
	"mvm_skangus_rc9_int_collateral_damage.pop: wave 7, no name: no Where, so it has no place to come in",
]);

const wave = (group: string, extra = "") =>
	`WaveSchedule { ${extra} Wave { WaveSpawn { Name red ${group} } } }`;

describe("groups that can never come", () => {
	test("finds each kind", () => {
		expect(
			groupsThatNeverCome(
				wave("Where spawnbot TotalCount 6 MaxActive 2 SpawnCount 3 TFBot { }")
			)
		).toEqual(["wave 1, red: SpawnCount 3 is over its MaxActive 2"]);
		const crowd = "Where spawnbot TotalCount 30 SpawnCount 30 TFBot { }";
		expect(groupsThatNeverCome(wave(crowd))).toEqual([
			"wave 1, red: SpawnCount 30 is over the robot limit 22",
		]);
		expect(groupsThatNeverCome(wave(crowd, "RobotLimit 32"))).toEqual([]);
		expect(
			groupsThatNeverCome(
				wave("TotalCount 1 TotalCurrency 100 Squad { Tank { } TFBot { } }")
			)
		).toEqual(["wave 1, red: no Where, so it has no place to come in"]);
	});

	test("finds a group that loses robots", () => {
		const start = "Where spawnbot TotalCount 4 SpawnCount 2";
		const two = "TFBot { Class Scout } TFBot { Class Pyro }";
		expect(groupsThatNeverCome(wave(`${start} ${two}`))).toEqual([
			"wave 1, red: names 2 robots without Squad or RandomChoice, so only the last one comes",
		]);
		expect(groupsThatNeverCome(wave(`${start} Squad { ${two} }`))).toEqual([]);
		expect(
			groupsThatNeverCome(
				wave(`${start} TFBot { Class Scout } TFBot { Class Scout }`)
			)
		).toEqual([]);
	});

	test("lets a lone tank and picture groups through", () => {
		expect(
			groupsThatNeverCome(wave("TotalCount 1 TotalCurrency 100 Tank { }"))
		).toEqual([]);
		expect(
			groupsThatNeverCome(wave("TotalCount 5 SpawnCount 0 TFBot { }"))
		).toEqual([]);
		expect(
			groupsThatNeverCome(wave("TotalCount 1 MaxActive 0 Support 1 TFBot { }"))
		).toEqual([]);
	});

	test("no mission of ours has one", () => {
		const faults = FOLDERS.flatMap((folder) =>
			readdirSync(join(MVM, folder))
				.filter((file) => file.toLowerCase().endsWith(".pop"))
				.flatMap((file) =>
					groupsThatNeverCome(
						readFileSync(join(MVM, folder, file), "latin1")
					).map((fault) => `${file}: ${fault}`)
				)
		);
		expect(faults.filter((fault) => !LEFT_ALONE.has(fault))).toEqual([]);
	});
});
