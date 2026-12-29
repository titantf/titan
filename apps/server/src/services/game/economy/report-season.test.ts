// The parts of one game report that add to the season (XP, stats, amounts and
// play time) read the running season once (#4611).
import { expect, test } from "bun:test";
import { SeasonPlayerModel } from "@hype/db";

import { stepsDuring, timesOf } from "../testing/steps";
import {
	A,
	joined,
	profileOf,
	setupEconomyTests,
	simServer,
} from "./economy.fixtures";

setupEconomyTests();

test("XP, stats, amounts and play time of one report read the season once", async () => {
	const sim = await simServer();
	await joined(sim, A);
	const report = async (counters: Record<string, number>) => {
		for (const [key, delta] of Object.entries(counters)) {
			sim.counter(A, key, delta);
		}
		sim.flushCounters(A);
		const { results } = await sim.flush();
		expect([...results.values()].map((r) => r.status)).toEqual(["applied"]);
	};
	// The first XP opens the season.
	await report({ "xp:kill": 30_000 });
	const steps = await stepsDuring(() =>
		report({
			"amount:damage": 500,
			"playtime:red": 5,
			"stat:deaths": 1,
			"xp:kill": 30_000,
		})
	);
	expect(timesOf(steps, "seasons.findOne")).toBe(1);
	const season = await SeasonPlayerModel.findOne({ steamId: A }).lean();
	expect(season?.stats).toMatchObject({ damage: 500, deaths: 1 });
	expect(season?.xp).toBe((await profileOf(A))?.score);
});
