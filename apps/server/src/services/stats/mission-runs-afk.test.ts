// The finished MvM runs of players who were AFK or never picked a class.
//   cd apps/server && bun test src/services/stats/mission-runs-afk.test.ts
import { describe, expect, test } from "bun:test";

import {
	ADA,
	BOB,
	CAT,
	detail,
	idsOf,
	list,
	saveRun,
	saveTry,
	WON_AT,
} from "./mission-runs.fixtures";
import { setupStatsDatabase } from "./stats.fixtures";

setupStatsDatabase();

describe("players who were AFK (#1985)", () => {
	const AWAY = { afk: true, afkSec: 240, aliveSec: 300 };

	test("the list says how long, and nothing for a run without it", async () => {
		await saveRun({}, [
			{ ...AWAY, afkWaves: 1, steamId: ADA, wavesPlayed: 1 },
			{ afkSec: 0, aliveSec: 300, steamId: BOB, wavesPlayed: 2 },
			{ steamId: CAT, wavesPlayed: 2 },
		]);
		const [run] = (await list()).items;
		expect(run?.players.map((p) => [p.steamId, p.afk])).toEqual([
			[ADA, { counts: false, of: 300, seconds: 240, waves: 1 }],
			[BOB, undefined],
			[CAT, undefined],
		]);
	});

	test("the run is no best time of theirs, but of the others", async () => {
		await saveRun({}, [
			{ ...AWAY, steamId: ADA },
			{ afkSec: 60, aliveSec: 300, steamId: BOB },
		]);
		const best = async (player: string) =>
			(await list({ player })).items[0]?.personalBest;
		expect(await best(ADA)).toBeUndefined();
		expect(await best(BOB)).toBe(true);
	});

	test("its place on the board is the others', not theirs", async () => {
		const id = await saveRun({}, [
			{ ...AWAY, steamId: ADA },
			{ afkSec: 60, aliveSec: 300, steamId: BOB },
		]);
		const rank = async (player?: string) =>
			(await list({ player })).items[0]?.rank;
		expect(await rank(ADA)).toBeUndefined();
		expect(await rank(BOB)).toBe(1);
		expect(await rank()).toBe(1);
		expect((await detail(id)).rank).toBe(1);
	});

	test("the page of the run says it for each wave", async () => {
		const id = await saveRun({}, [
			{ afkSec: 90, afkWaves: 1, aliveSec: 200, steamId: ADA },
			{ steamId: BOB },
		]);
		await Promise.all([
			saveTry(id, ADA, { afk: true, afkSec: 90, aliveSec: 100 }),
			saveTry(id, BOB, { damage: 10 }),
			saveTry(id, ADA, {
				afkSec: 0,
				aliveSec: 100,
				playedAt: WON_AT,
				wave: 2,
			}),
			saveTry(id, BOB, { damage: 10, playedAt: WON_AT, wave: 2 }),
		]);
		const { players, tries } = await detail(id);
		const ada = players.find((p) => p.steamId === ADA);
		expect(ada).toMatchObject({
			afk: { counts: true, of: 200, seconds: 90, waves: 1 },
			wavesPlayed: 1,
		});
		expect(players.find((p) => p.steamId === BOB)).not.toHaveProperty("afk");
		const adaIn = (n: number) =>
			tries[n]?.players.find((p) => p.steamId === ADA)?.afk;
		expect(adaIn(0)).toEqual({ counts: false, of: 100, seconds: 90 });
		expect(adaIn(1)).toBeUndefined();
	});
});

describe("players without a class (#3179)", () => {
	const SAT_OUT = { afk: true, afkSec: 0, aliveSec: 0 };

	test("are not among the players of the run", async () => {
		const id = await saveRun({}, [
			{ ...SAT_OUT, afkWaves: 1, classes: [], steamId: ADA, wavesPlayed: 0 },
			{ afkSec: 0, aliveSec: 100, steamId: BOB, wavesPlayed: 1 },
		]);
		await Promise.all([
			saveTry(id, ADA, SAT_OUT),
			saveTry(id, BOB, { afkSec: 0, aliveSec: 100, damage: 10 }),
		]);
		const [run] = (await list()).items;
		expect(run).toMatchObject({ teamSize: 2 });
		expect(run?.players.map((p) => p.steamId)).toEqual([BOB]);
		const { players, tries } = await detail(id);
		expect(players.map((p) => p.steamId)).toEqual([BOB]);
		expect(tries[0]?.players.map((p) => p.steamId)).toEqual([BOB]);
	});

	test("do not have it in their own runs", async () => {
		const id = String(
			await saveRun({}, [{ ...SAT_OUT, steamId: ADA }, { steamId: BOB }])
		);
		expect(await list({ player: ADA })).toMatchObject({
			items: [],
			maps: [],
			total: 0,
		});
		expect(await idsOf({ q: ADA })).toEqual([]);
		expect(await idsOf({ player: BOB })).toEqual([id]);
	});

	test("do not make the same team a second one", async () => {
		const best = await saveRun({ time: 200 }, [{ steamId: BOB }]);
		const again = await saveRun({ time: 250 }, [
			{ ...SAT_OUT, steamId: ADA },
			{ steamId: BOB },
		]);
		const rival = await saveRun({ time: 300 }, [{ steamId: CAT }]);
		const ranks = await Promise.all(
			[best, again, rival].map(async (id) => (await detail(id)).rank)
		);
		expect(ranks).toEqual([1, undefined, 2]);
	});

	test("who picked one later are in the waves after that", async () => {
		const id = await saveRun({}, [
			{
				afkSec: 0,
				afkWaves: 1,
				aliveSec: 100,
				classes: [1],
				steamId: ADA,
				wavesPlayed: 1,
			},
		]);
		await saveTry(id, ADA, SAT_OUT);
		await saveTry(id, ADA, {
			afkSec: 0,
			aliveSec: 100,
			class: 1,
			playedAt: WON_AT,
			wave: 2,
		});
		const { players, tries } = await detail(id);
		expect(players).toMatchObject([{ steamId: ADA, wavesPlayed: 1 }]);
		expect(tries.map((one) => one.players.length)).toEqual([0, 1]);
	});
});
