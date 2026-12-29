// The orders of the finished MvM runs, and one mission or team size of them
// (#4160). The other choices are in mission-runs.test.ts.
//   cd apps/server && bun test src/services/stats/mission-runs-order.test.ts
import { beforeEach, describe, expect, test } from "bun:test";

import {
	ADA,
	BOB,
	CAT,
	idsOf,
	list,
	MINUTE,
	saveRun,
} from "./mission-runs.fixtures";
import { ago, setupStatsDatabase } from "./stats.fixtures";

setupStatsDatabase();

const COAL = "mvm_coaltown";
const DECOY = "mvm_decoy";
const AMBUSH = "mvm_decoy_adv_ambush";

describe("orders of the runs", () => {
	const runs = {} as Record<"cheated" | "fast" | "older" | "slow", string>;

	beforeEach(async () => {
		runs.fast = String(
			await saveRun({ completedAt: ago(4 * MINUTE), stars: 2, time: 200 })
		);
		runs.slow = String(
			await saveRun({ completedAt: ago(3 * MINUTE), stars: 5, time: 900 })
		);
		// Nobody saved the time or the stars of the first runs.
		runs.older = String(
			await saveRun({ completedAt: ago(2 * MINUTE), time: -1 })
		);
		runs.cheated = String(
			await saveRun({ invalid: "cheats", stars: 5, time: 10 })
		);
	});

	test("newest first, also when nothing is asked for", async () => {
		const newest = [runs.older, runs.slow, runs.fast];
		expect(await idsOf()).toEqual(newest);
		expect(await idsOf({ sort: "newest" })).toEqual(newest);
	});

	test("the fastest of a mission, without the runs that have no time", async () => {
		expect(await idsOf({ mission: COAL, sort: "fastest" })).toEqual([
			runs.fast,
			runs.slow,
		]);
	});

	test("a run without a rank is never above a ranked one", async () => {
		const late = String(await saveRun({ time: 60, unranked: "late" }));
		const old = String(await saveRun({ time: 50, unranked: null }));
		expect(
			await idsOf({ invalid: true, mission: COAL, sort: "fastest" })
		).toEqual([runs.fast, runs.slow, old, late, runs.cheated]);
	});

	test("times of two missions are not compared", async () => {
		expect(await idsOf({ sort: "fastest" })).toEqual(await idsOf());
	});

	test("the most stars, then the ones without any", async () => {
		expect(await idsOf({ sort: "stars" })).toEqual([
			runs.slow,
			runs.fast,
			runs.older,
		]);
	});

	test("one that does not count is never above one that does", async () => {
		const wanted = { invalid: true, mission: COAL };
		expect((await idsOf({ ...wanted, sort: "fastest" })).at(-1)).toBe(
			runs.cheated
		);
		expect((await idsOf({ ...wanted, sort: "stars" })).at(-1)).toBe(
			runs.cheated
		);
		expect((await idsOf(wanted))[0]).toBe(runs.cheated);
	});
});

describe("a mission and a team size", () => {
	const runs = {} as Record<"ambush" | "coal" | "decoy", string>;

	beforeEach(async () => {
		runs.coal = String(
			await saveRun({ completedAt: ago(3 * MINUTE) }, [
				{ steamId: ADA },
				{ steamId: BOB },
				{ steamId: CAT },
			])
		);
		runs.decoy = String(
			await saveRun({ completedAt: ago(2 * MINUTE), map: DECOY })
		);
		runs.ambush = String(
			await saveRun({ map: DECOY, popfile: AMBUSH }, [
				{ steamId: ADA },
				{ steamId: BOB },
			])
		);
	});

	test("the runs of one mission, in any case", async () => {
		expect(await idsOf({ mission: AMBUSH })).toEqual([runs.ambush]);
		expect(await idsOf({ mission: AMBUSH.toUpperCase() })).toEqual([
			runs.ambush,
		]);
		expect(await idsOf({ map: COAL, mission: AMBUSH })).toEqual([]);
		expect(await idsOf({ mission: "no_such_mission" })).toEqual([]);
	});

	test("the runs of a team size", async () => {
		expect(await idsOf({ team: 1 })).toEqual([runs.decoy]);
		expect(await idsOf({ team: 3 })).toEqual([runs.coal]);
		expect(await idsOf({ team: 6 })).toEqual([]);
	});

	test("the missions to pick are the ones of the picked map", async () => {
		const idsToPick = async (wanted: Parameters<typeof list>[0]) =>
			(await list(wanted)).missions.map(({ id }) => id).sort();
		expect(await idsToPick({})).toEqual([]);
		expect(await idsToPick({ map: DECOY })).toEqual([DECOY, AMBUSH]);
		expect(await idsToPick({ mission: AMBUSH })).toEqual([DECOY, AMBUSH]);
		expect(await idsToPick({ map: COAL })).toEqual([COAL]);
	});

	test("the team sizes to pick are the ones of the picked mission", async () => {
		expect((await list()).teams).toEqual([1, 2, 3]);
		expect((await list({ map: DECOY })).teams).toEqual([1, 2]);
		expect((await list({ mission: AMBUSH })).teams).toEqual([2]);
	});
});
