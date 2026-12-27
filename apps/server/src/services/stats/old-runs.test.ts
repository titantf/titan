// bun test apps/server/src/services/stats/old-runs.test.ts
// The MvM runs from before the ranked rules (#1443): which mission they are
// of, and how a board lists them. And a player's own times.
import { describe, expect, test } from "bun:test";
import {
	NovusMapModel,
	NovusMissionCompletionModel,
	NovusMissionModel,
	NovusWaveModel,
} from "@hype/db";

import { clearCache } from "./cache";
import { missionTimesBoard } from "./mission-times";
import { nameOldRuns } from "./old-runs";
import { playerMissionTimes } from "./player-missions";
import { ago, ObjectId, setupStatsDatabase } from "./stats.fixtures";

setupStatsDatabase();

const COALTOWN = "mvm_coaltown";
const ADVANCED = "mvm_coaltown_advanced";
const DAY = 86_400_000;
const sid = (n: number) => String(76_561_198_600_000_000n + BigInt(n));

type Id = InstanceType<typeof ObjectId>;

/** A finished run; without `extra` a row as it was before the rules. */
async function saveRun(
	seconds: number,
	players: number[],
	extra: Record<string, unknown> = {}
): Promise<Id> {
	const sessionId = new ObjectId();
	await NovusMissionCompletionModel.collection.insertMany(
		players.map((n) => ({
			completedAt: ago(DAY * 900),
			sessionId,
			steamId: sid(n),
			time: seconds,
			...extra,
		}))
	);
	return sessionId;
}

const ranked = (extra: Record<string, unknown> = {}) => ({
	map: COALTOWN,
	popfile: ADVANCED,
	teamSize: 1,
	unranked: "",
	x1000: false,
	...extra,
});

/** The catalogue's mission with this popfile suffix ("": the map's own). */
async function stockMission(popfile: string): Promise<Id> {
	const mapId = new ObjectId();
	const _id = new ObjectId();
	await NovusMapModel.collection.insertOne({ _id: mapId, name: COALTOWN });
	await NovusMissionModel.collection.insertOne({ _id, mapId, popfile });
	return _id;
}

const saveWave = (sessionId: Id, missionId?: Id) =>
	NovusWaveModel.collection.insertOne({
		playedAt: ago(DAY * 900),
		sessionId,
		steamId: sid(1),
		success: true,
		time: 60,
		wave: 1,
		...(missionId ? { missionId } : {}),
	});

const board = (mission: string, team?: number) =>
	missionTimesBoard({ mission, team }, () => Promise.resolve());

const secondsOf = (rows: { seconds: number }[]) => rows.map((r) => r.seconds);

describe("old runs", () => {
	test("are listed apart, once their waves say which mission it was", async () => {
		const [advanced, own] = await Promise.all([
			stockMission("advanced"),
			stockMission(""),
		]);
		const run = await saveRun(1500, [1, 2]);
		await saveWave(run, advanced);
		await saveWave(await saveRun(1400, [3]), own);
		expect((await board(ADVANCED)).older).toEqual([]);

		expect(await nameOldRuns()).toEqual({ named: 3 });
		clearCache();
		const { items, mission, older } = await board(ADVANCED);
		expect(items).toEqual([]);
		expect(mission).toMatchObject({ bestSeconds: null, runs: 0 });
		// With its id: the row opens the page of the run.
		expect(older).toMatchObject([
			{ id: String(run), seconds: 1500, teamSize: 2 },
		]);
		expect(older[0]?.players.map((p) => p.steamId)).toEqual([sid(1), sid(2)]);
		expect(older[0]).not.toHaveProperty("rank");
		expect(secondsOf((await board(COALTOWN)).older)).toEqual([1400]);
		expect((await board(ADVANCED, 1)).older).toEqual([]);
	});

	test("without one known mission stay off, and are looked at once", async () => {
		const [advanced, own] = await Promise.all([
			stockMission("advanced"),
			stockMission(""),
		]);
		const mixed = await saveRun(1500, [1]);
		await saveWave(mixed, advanced);
		await saveWave(mixed, own);
		await saveWave(await saveRun(1400, [2]));
		expect(await nameOldRuns()).toEqual({ named: 0 });
		expect(await NovusMissionCompletionModel.countDocuments({ map: "" })).toBe(
			2
		);
		await saveWave(mixed, advanced);
		expect(await nameOldRuns()).toEqual({ named: 0 });
		expect((await board(ADVANCED)).older).toEqual([]);
	});

	test("never mix with ranked and refused ones", async () => {
		await saveRun(900, [1], ranked());
		await saveRun(800, [1], ranked({ unranked: "cheats" }));
		await saveRun(700, [1], { map: COALTOWN, popfile: ADVANCED });
		await saveRun(43_200, [2], { map: COALTOWN, popfile: ADVANCED });
		const { items, older } = await board(ADVANCED);
		expect(secondsOf(items)).toEqual([900]);
		expect(secondsOf(older)).toEqual([700]);
	});
});

describe("a player's times", () => {
	test("the best of each mission and group, records first", async () => {
		await saveRun(900, [1], ranked({ completedAt: ago(DAY) }));
		await saveRun(950, [1], ranked());
		await saveRun(600, [2], ranked());
		await saveRun(1000, [1], ranked({ stars: 4, x1000: true }));
		await saveRun(
			950,
			[1],
			ranked({ completedAt: ago(DAY * 901), extendedUpgrades: true })
		);
		await saveRun(100, [1], ranked({ unranked: "cheats" }));
		await saveRun(100, [1], { map: COALTOWN, popfile: ADVANCED });
		const { items, runs, total } = await playerMissionTimes(sid(1));
		expect(total).toBe(3);
		// The refused run and the one from before the rules are finished too.
		expect(runs).toEqual({
			bestRank: 1,
			missions: 1,
			records: 2,
			runs: 6,
			stars: 4,
		});
		expect(items).toMatchObject([
			{ extended: false, record: true, seconds: 1000, stars: 4, x1000: true },
			{ extended: true, record: true, seconds: 950, x1000: false },
			{
				extended: false,
				id: ADVANCED,
				record: false,
				seconds: 900,
				teamSize: 1,
			},
		]);
		expect(await playerMissionTimes(sid(9))).toEqual({
			invalid: [],
			items: [],
			runs: { bestRank: null, missions: 0, records: 0, runs: 0, stars: 0 },
			total: 0,
		});
	});
});
