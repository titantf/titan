// bun test apps/server/src/services/stats/mission-run-rename.test.ts
// Runs saved under a mission's title move to its file name with the stars that
// were paid for them (#2944): the mission is listed once, no star is paid twice.
import { expect, test } from "bun:test";
import {
	NovusMissionCompletionModel,
	NovusRankRewardModel,
	NovusStarRewardModel,
	NovusStarTimesModel,
	NovusWaveModel,
} from "@hype/db";

import { renameMissionRuns } from "./mission-run-rename";
import { ago, ObjectId, setupStatsDatabase } from "./stats.fixtures";

setupStatsDatabase();

const A = "76561198600000001";
const B = "76561198600000002";
const MAP = "mvm_production_rc6";
const WRONG = "int_low_carbon_steal";
const RIGHT = `${MAP}_${WRONG}`;
const RENAME = { from: WRONG, map: MAP, to: RIGHT };

const run = (popfile: string, steamId: string, map = MAP) => ({
	completedAt: ago(1000),
	map,
	popfile,
	sessionId: new ObjectId(),
	steamId,
	time: 900,
	unranked: "",
});
const star = (mission: string, steamId: string, stars: number) => ({
	chest: "rare",
	map: MAP,
	mission,
	paidAt: ago(1000),
	star: stars,
	steamId,
});

const seedRuns = async () => {
	await NovusMissionCompletionModel.collection.insertMany([
		run(WRONG, A),
		run(WRONG, B),
		run(RIGHT, A),
		run(WRONG, A, "mvm_other"),
	]);
	await NovusWaveModel.collection.insertMany([
		{ map: MAP, playedAt: ago(1000), popfile: WRONG, steamId: A, wave: 1 },
		{ map: MAP, playedAt: ago(1000), popfile: "", steamId: A, wave: 1 },
	]);
	await NovusStarTimesModel.collection.insertOne({
		map: MAP,
		popfile: WRONG,
		teamSize: 6,
		x1000: false,
	});
	await NovusStarRewardModel.collection.insertMany([
		star(WRONG, A, 2),
		star(WRONG, A, 3),
		star(RIGHT, A, 2),
		star(WRONG, B, 2),
	]);
};

const starsOf = async (mission: string) =>
	(await NovusStarRewardModel.find({ mission }).lean())
		.map((row) => `${row.steamId === A ? "A" : "B"}${row.star}`)
		.sort();

test("the runs and their paid stars move to the mission's own name, once", async () => {
	await seedRuns();
	const all = { runs: 2, starTimes: 1, stars: 3, waves: 1 };
	expect(await renameMissionRuns(RENAME, false)).toEqual(all);
	expect(await starsOf(WRONG)).toEqual(["A2", "A3", "B2"]);

	expect(await renameMissionRuns(RENAME, true)).toEqual(all);
	const runsOf = (popfile: string, map = MAP) =>
		NovusMissionCompletionModel.countDocuments({ map, popfile });
	expect(await runsOf(RIGHT)).toBe(3);
	expect(await runsOf(WRONG)).toBe(0);
	expect(await runsOf(WRONG, "mvm_other")).toBe(1);
	expect(await NovusWaveModel.countDocuments({ popfile: RIGHT })).toBe(1);
	expect(await NovusStarTimesModel.countDocuments({ popfile: WRONG })).toBe(0);
	expect(await starsOf(RIGHT)).toEqual(["A2", "A3", "B2"]);
	expect(await starsOf(WRONG)).toEqual([]);

	expect(await renameMissionRuns(RENAME, true)).toEqual({
		runs: 0,
		starTimes: 0,
		stars: 0,
		waves: 0,
	});
});

test("a board that paid places of the week is left alone", async () => {
	await seedRuns();
	await NovusRankRewardModel.collection.insertOne({
		board: `${WRONG}:6:false:false`,
		paidAt: ago(1000),
		place: 1,
		players: 5,
		steamId: A,
		week: "2026-12-21",
		xp: 1,
	});
	await expect(renameMissionRuns(RENAME, true)).rejects.toThrow("Places");
	expect(await starsOf(WRONG)).toEqual(["A2", "A3", "B2"]);
});
