// bun test apps/server/src/services/stats/mission-versions.test.ts
// The versions runs were played on (#1845): two of one list side by side on a
// board, the choice of one, and older runs that never said theirs.
import { describe, expect, test } from "bun:test";
import {
	BalanceVersionModel,
	NovusMissionCompletionModel,
	NovusWaveModel,
} from "@hype/db";

import { missionTimesBoard } from "./mission-times";
import { parseVersion, playedOn } from "./mission-versions";
import { playerMissionTimes } from "./player-missions";
import { ago, ObjectId, setupStatsDatabase } from "./stats.fixtures";

setupStatsDatabase();

const MISSION = "mvm_coaltown_advanced";
const DAY = 86_400_000;
const sid = (n: number) => String(76_561_198_610_000_000n + BigInt(n));

/** An x1000 run of one player with one wave. */
async function saveRun(
	player: number,
	time: number,
	extra: Record<string, unknown> = {},
	at = ago(DAY)
) {
	const row = {
		map: "mvm_coaltown",
		popfile: MISSION,
		sessionId: new ObjectId(),
		steamId: sid(player),
		teamSize: 1,
		time,
		unranked: "",
		x1000: true,
		...extra,
	};
	await NovusMissionCompletionModel.collection.insertOne({
		...row,
		completedAt: at,
	});
	await NovusWaveModel.collection.insertOne({
		...row,
		playedAt: at,
		success: true,
		wave: 1,
	});
}

const on = (version: number) => ({
	listVersions: [`x1000:${version}`, "x1000-mvm:0"],
	missionHash: "3fa9c01e",
	serverVersion: "3.2.2.793",
});

const board = (
	wanted: { invalid?: boolean; team?: number; version?: string } = {}
) =>
	missionTimesBoard({ mission: MISSION, x1000: true, ...wanted }, () =>
		Promise.resolve()
	);

test("a version in its parts", () => {
	expect(parseVersion("x1000-mvm:12")).toEqual({
		list: "x1000-mvm",
		version: 12,
	});
	for (const broken of ["", "x1000", "x1000:", "x1000:a", "new:1", ":1"]) {
		expect(parseVersion(broken)).toBeUndefined();
	}
});

test("what a row says: nothing, no lists, or its lists", () => {
	expect(playedOn({ listVersions: null, mods: null })).toEqual({});
	expect(playedOn({ listVersions: [] })).toEqual({ versions: { lists: [] } });
	expect(playedOn({ ...on(2), mods: ["fast"] })).toEqual({
		mods: ["fast"],
		versions: {
			lists: [
				{ list: "x1000", version: 2 },
				{ list: "x1000-mvm", version: 0 },
			],
			mission: "3fa9c01e",
			server: "3.2.2.793",
		},
	});
});

describe("a board", () => {
	const savedAt = ago(DAY * 9);
	const firstRun = ago(DAY * 5);
	const save = async () => {
		await BalanceVersionModel.collection.insertOne({
			createdAt: savedAt,
			list: "x1000",
			number: 2,
		});
		await saveRun(1, 100, on(1), firstRun);
		await saveRun(2, 200, on(2), ago(DAY * 3));
		await saveRun(3, 150);
	};

	test("shows all versions side by side, and says which there are", async () => {
		await save();
		const all = await board();
		expect(
			all.items.map((r) => [r.seconds, r.versions?.lists[0]?.version])
		).toEqual([
			[100, 1],
			[150, undefined],
			[200, 2],
		]);
		expect(all).toMatchObject({ unknownVersions: 1, version: null });
		expect(all.versions).toEqual([
			// A version nobody finds any more has the date of its first run.
			{
				list: "x1000",
				runs: 1,
				startedAt: savedAt.toISOString(),
				version: 2,
			},
			{
				list: "x1000",
				runs: 1,
				startedAt: firstRun.toISOString(),
				version: 1,
			},
			{
				list: "x1000-mvm",
				runs: 2,
				startedAt: firstRun.toISOString(),
				version: 0,
			},
		]);
	});

	test.each([
		["x1000:1", [100]],
		["x1000:2", [200]],
		["x1000-mvm:0", [100, 200]],
		["unknown", [150]],
		["x1000:7", []],
	] as const)("with %s only its runs and waves", async (version, seconds) => {
		await save();
		const picked = await board({ version });
		expect(picked.items.map((r) => r.seconds)).toEqual([...seconds]);
		expect(picked.waves.map((w) => w.seconds)).toEqual(
			[...seconds].slice(0, 1)
		);
		expect(picked.version).toBe(version);
		// Every version stays there to pick, and the record is still the record.
		expect(picked.versions).toHaveLength(3);
		expect(picked.unknownVersions).toBe(1);
		expect(picked.mission.x1000BestSeconds).toBe(100);
	});

	test("the counts are of the shown team size, and every version stays", async () => {
		await save();
		await saveRun(4, 300, { ...on(2), teamSize: 2 });
		const countsOf = async (team?: number) => {
			const { unknownVersions, versions } = await board({ team });
			return [...versions.map(({ runs }) => runs), unknownVersions];
		};
		expect(await countsOf()).toEqual([2, 1, 3, 1]);
		expect(await countsOf(1)).toEqual([1, 1, 2, 1]);
		expect(await countsOf(2)).toEqual([1, 0, 1, 0]);
	});

	test("invalid runs are filtered too", async () => {
		const god = { invalid: "god", unranked: "admin" };
		await saveRun(1, 50, { ...on(1), ...god });
		await saveRun(2, 60, { ...on(2), ...god });
		const { invalid, versions } = await board({
			invalid: true,
			version: "x1000:2",
		});
		expect(invalid?.map((r) => r.seconds)).toEqual([60]);
		// Only versions with ranked runs are there to pick.
		expect(versions).toEqual([]);
	});
});

test("a profile's times say their version", async () => {
	await saveRun(1, 100, on(2));
	await saveRun(2, 100);
	const [mine] = (await playerMissionTimes(sid(1))).items;
	expect(mine?.versions).toEqual({
		lists: [
			{ list: "x1000", version: 2 },
			{ list: "x1000-mvm", version: 0 },
		],
		mission: "3fa9c01e",
		server: "3.2.2.793",
	});
	const [older] = (await playerMissionTimes(sid(2))).items;
	expect(older).not.toHaveProperty("versions");
});
