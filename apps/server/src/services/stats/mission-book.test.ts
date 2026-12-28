// The MvM Book of a player (#4074): every state of a mission and its chests, the
// chest of the map, and what is not part of the 100%.
//   cd apps/server && bun test src/services/stats/mission-book.test.ts
import { beforeEach, describe, expect, test } from "bun:test";
import {
	BOOK_STARS,
	type BookMission,
	bookChestState,
} from "@hype/contracts/mission-book";
import { countsForMapChest } from "@hype/contracts/mission-times";
import {
	NovusMissionCompletionModel,
	NovusStarRewardModel,
	NovusStarTimesModel,
	NovusWaveModel,
} from "@hype/db";

import { clearCache } from "./cache";
import { missionBook } from "./mission-book";
import { missionRecords, missionsOfMap } from "./mission-records";
import { myMissionStars } from "./mission-stars";
import { playerRuns } from "./player-runs";
import { ago, ObjectId, setupStatsDatabase } from "./stats.fixtures";

setupStatsDatabase();

const PLAYER = "76561198600000001";
const MAP = "mvm_coaltown";
const OWN = { map: MAP, popfile: "" };
const DAY = 86_400_000;

/** A finished ranked run of Crash Course, alone, with all of its waves. */
async function saveRun(extra: Record<string, unknown> = {}) {
	await NovusMissionCompletionModel.collection.insertOne({
		...OWN,
		bonusXp: 0,
		completedAt: ago(DAY),
		sessionId: new ObjectId(),
		steamId: PLAYER,
		teamSize: 1,
		time: 700,
		unranked: "",
		waves: 1,
		wavesPlayed: 1,
		x1000: false,
		...extra,
	});
}

const saveWave = (extra: Record<string, unknown> = {}) =>
	NovusWaveModel.collection.insertOne({
		...OWN,
		playedAt: ago(DAY),
		sessionId: new ObjectId(),
		steamId: PLAYER,
		success: false,
		teamSize: 1,
		time: 60,
		unranked: "",
		wave: 1,
		x1000: false,
		...extra,
	});

const savePaid = (mission: string, stars: readonly number[], map = MAP) =>
	NovusStarRewardModel.create(
		stars.map((star) => ({
			chest: "Common",
			map,
			mission,
			paidAt: new Date(),
			star,
			steamId: PLAYER,
		}))
	);

const saveTimes = (times: number[], extra: Record<string, unknown> = {}) =>
	NovusStarTimesModel.create({
		...OWN,
		clears: 50,
		day: "2026-01-01",
		teamSize: 1,
		times,
		x1000: false,
		...extra,
	});

async function readBook() {
	clearCache();
	return await missionBook(PLAYER);
}

/** A mission of the book, and its map. */
async function find(id: string = MAP) {
	const book = await readBook();
	for (const map of book.maps) {
		const mission = map.missions.find((one) => one.id === id);
		if (mission) {
			return { book, map, mission };
		}
	}
	throw new Error(`${id} is not in the book`);
}

const chestsOf = ({ mine }: BookMission) =>
	BOOK_STARS.map((star) => bookChestState(mine, star));

let counted: string[] = [];
beforeEach(async () => {
	counted = missionsOfMap(await missionRecords(), MAP)
		.filter(countsForMapChest)
		.map(({ id }) => id);
	expect(counted).toContain(MAP);
});

describe("the state of a mission", () => {
	test("never played: it is there, with nothing on it", async () => {
		const { book, map, mission } = await find();
		expect(mission).not.toHaveProperty("mine");
		expect(chestsOf(mission)).toEqual(new Array(4).fill("missing"));
		expect(map.missions.map(({ id }) => id).sort()).toEqual(counted.sort());
		expect(map.chest).toEqual({ earned: false, left: counted.length });
		expect(book.extraFinished).toBe(0);
		const { fiveStars, mapChests, missions, starChests } = book.totals;
		expect([
			fiveStars.done,
			mapChests.done,
			missions.done,
			starChests.done,
		]).toEqual([0, 0, 0, 0]);
		expect(starChests.of).toBe(missions.of * 4);
		expect(fiveStars.of).toBe(missions.of);
	});

	test("a lost wave, or a run that does not count, is not finished", async () => {
		await saveWave();
		const played = { finished: false, paid: [], payable: 0, stars: 0 };
		expect((await find()).mission.mine).toEqual(played);
		await saveRun({ stars: 5, unranked: "cheats", invalid: "cheats" });
		await saveRun({ afk: true, afkSec: 500, stars: 5 });
		const { book, mission } = await find();
		expect(mission.mine).toEqual(played);
		expect(book.totals.missions.done).toBe(0);
	});

	test("a run they had no class in is not even played", async () => {
		await saveRun({ afk: true, afkSec: 0, stars: 5 });
		await saveWave({ afk: true, afkSec: 0 });
		expect((await find()).mission).not.toHaveProperty("mine");
	});

	test("a run from before the ranked rules is finished, without stars", async () => {
		await saveRun({ unranked: undefined, x1000: undefined });
		await NovusMissionCompletionModel.collection.updateMany(
			{},
			{ $unset: { unranked: "", x1000: "" } }
		);
		const { book, mission } = await find();
		expect(mission.mine).toEqual({
			finished: true,
			next: { stars: 1 },
			paid: [],
			payable: 0,
			stars: 0,
		});
		expect(book.totals.missions.done).toBe(1);
	});

	for (const stars of [1, 2, 3, 4]) {
		test(`${stars} of 5 stars, and the time for the next one`, async () => {
			const times = [300, 400, 500, 600];
			await saveTimes(times);
			await saveRun({ exact: true, stars, time: 650.5 });
			const { book, mission } = await find();
			const seconds = times[4 - stars] ?? 0;
			expect(mission.mine).toMatchObject({
				best: { exact: true, extended: false, seconds: 650.5, teamSize: 1 },
				finished: true,
				next: {
					at: { gap: 650.5 - seconds, seconds, teamSize: 1, x1000: false },
					stars: stars + 1,
				},
				stars,
			});
			expect(book.totals.missions.done).toBe(1);
			expect(book.totals.fiveStars.done).toBe(0);
		});
	}

	test("5 stars ask for nothing more", async () => {
		await saveTimes([300, 400, 500, 600]);
		await saveRun({ stars: 5, time: 250 });
		const { book, mission } = await find();
		expect(mission.mine).toMatchObject({ finished: true, stars: 5 });
		expect(mission.mine).not.toHaveProperty("next");
		expect(book.totals.fiveStars.done).toBe(1);
	});

	test("the next star is where they are closest, without modifiers", async () => {
		await saveTimes([300, 400, 500, 600]);
		await saveTimes([800, 900, 1000, 1100], { x1000: true });
		await saveRun({ stars: 2, time: 590 });
		await saveRun({ stars: 2, time: 1010, x1000: true });
		await saveRun({ mods: ["glass"], stars: 2, time: 501 });
		const { mine } = (await find()).mission;
		expect(mine?.best).toMatchObject({ seconds: 501, x1000: false });
		expect(mine?.next).toEqual({
			at: { extended: false, gap: 10, seconds: 1000, teamSize: 1, x1000: true },
			stars: 3,
		});
	});

	test("without star times the next star has no time", async () => {
		await saveRun({ stars: 2 });
		expect((await find()).mission.mine?.next).toEqual({ stars: 3 });
	});
});

describe("the star chests", () => {
	test("earned, on their way, and too few waves played", async () => {
		await savePaid(MAP, [2]);
		await saveRun({ stars: 3 });
		await saveRun({ stars: 4, waves: 4, wavesPlayed: 1 });
		const { book, map, mission } = await find();
		expect(chestsOf(mission)).toEqual(["earned", "owed", "waves", "missing"]);
		expect(book.totals.starChests.done).toBe(1);
		expect(map.chest?.left).toBe(counted.length);
	});
});

describe("the chest of the map", () => {
	test("needs the chest for 5 stars on each mission", async () => {
		const [last, ...others] = counted;
		for (const mission of others) {
			// biome-ignore lint/performance/noAwaitInLoops: a few rows of a test
			await savePaid(mission, [2, 3, 4, 5]);
		}
		expect((await find()).map.chest).toEqual({ earned: false, left: 1 });
		await savePaid(last ?? "", [5]);
		expect((await find()).map.chest).toEqual({ earned: false, left: 0 });
		await savePaid("", [5]);
		const { book, map } = await find();
		expect(map.chest).toEqual({ earned: true, left: 0 });
		expect(book.totals.mapChests.done).toBe(1);
	});

	test("stays earned when the map got a new mission", async () => {
		await savePaid("", [5]);
		expect((await find()).map.chest).toEqual({
			earned: true,
			left: counted.length,
		});
	});
});

describe("other names and missions that do not count", () => {
	test("a renamed mission has its runs and chests under the new name", async () => {
		const map = "mvm_alps";
		const old = "mvm_alps_solo_one_mann_army";
		await saveRun({ map, popfile: old, stars: 2 });
		await savePaid(old, [2], map);
		const { mission } = await find("mvm_alps_int_solo_one_mann_army");
		expect(mission.mine).toMatchObject({ finished: true, paid: [2], stars: 2 });
		await expect(find(old)).rejects.toThrow("not in the book");
	});

	test("a mission on no server is listed when played, outside the 100%", async () => {
		const before = (await readBook()).totals;
		const id = `${MAP}_gone_for_good`;
		await saveRun({ popfile: id, stars: 5 });
		const { book, map, mission } = await find(id);
		expect(mission).toMatchObject({
			extra: "other",
			mine: { finished: true, stars: 5 },
		});
		expect(map.missions.at(-1)?.id).toBe(id);
		expect(map.chest?.left).toBe(counted.length);
		expect(book.totals).toEqual(before);
		expect(book.extraFinished).toBe(1);
	});
});

test("the book adds up to the Runs tab and the records pages", async () => {
	await saveRun({ stars: 3 });
	await saveRun({ popfile: `${MAP}_gone_for_good` });
	await saveRun({ map: "mvm_decoy", stars: 1, x1000: true });
	await saveWave({ map: "mvm_mannworks" });
	const { extraFinished, maps, totals } = await readBook();
	const [{ summary }, { items }] = await Promise.all([
		playerRuns(PLAYER),
		myMissionStars(PLAYER),
	]);
	expect(totals.missions.done + extraFinished).toBe(summary.missions);
	const shown = maps
		.flatMap(({ missions }) => missions)
		.filter(({ mine }) => (mine?.stars ?? 0) > 0)
		.map(({ id, mine }) => [id, mine?.stars])
		.sort();
	expect(shown).toEqual(
		items.map(({ id, stars }) => [id, Math.max(...Object.values(stars))])
	);
});
