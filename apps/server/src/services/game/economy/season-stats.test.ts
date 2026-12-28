// Season board stats (#472): `stat:<key>` and `amount:<key>` counters add to
// the career stats and to the running season's stats; dev servers add none
// to the season. Uses the economy harness (economy.fixtures.ts).
//
// Run: TEST_DATABASE_URL=mongodb://127.0.0.1:27017/hype_test_game_economy?replicaSet=rs0 \
//      bun test src/services/game/economy/season-stats.test.ts

import { describe, expect, test } from "bun:test";
import { GamePlayerRevModel, SeasonPlayerModel } from "@hype/db";

import { handleChange } from "../core/rev-changes";
import {
	A,
	joined,
	profileOf,
	setupEconomyTests,
	simServer,
} from "./economy.fixtures";
import { collectAmounts, seasonStatsOf } from "./progress";

setupEconomyTests();

const seasonStats = async (steamId: string) =>
	(await SeasonPlayerModel.findOne({ steamId }).lean())?.stats as
		| Record<string, number>
		| undefined;

describe("season stats (pure)", () => {
	test("amount counters: known keys add up, unknown keys are ignored", () => {
		const entry = (key: string, delta: number) => ({
			delta,
			key: `amount:${key}`,
			parts: key.split(":"),
		});
		const { ignored, inc } = collectAmounts([
			entry("damage", 300),
			entry("damage", 450),
			entry("healing", 90),
			entry("mana", 5),
			entry("damage:extra", 1),
		]);
		expect(inc).toEqual({ "stats.damage": 750, "stats.healing": 90 });
		expect(ignored).toEqual(["amount:mana", "amount:damage:extra"]);
	});

	test("only season keys go to the season", () => {
		expect(
			seasonStatsOf({
				"stats.headshots": 2,
				"stats.kills": 3,
				"stats.robotDeaths": 4,
			})
		).toEqual({ headshots: 2, kills: 3 });
	});
});

describe("season stats (counters)", () => {
	test("stat and amount counters add to the profile and the season", async () => {
		const sim = await simServer();
		await joined(sim, A);
		sim.counter(A, "stat:kills", 3);
		sim.counter(A, "stat:headshots", 2);
		sim.counter(A, "amount:damage", 1234);
		sim.counter(A, "amount:healing", 400);
		sim.flushCounters(A);
		await sim.flush();
		await sim.drain();
		const p = await profileOf(A);
		const career = p?.stats as Record<string, number> | undefined;
		expect(career?.kills).toBe(3);
		expect(career?.headshots).toBe(2);
		expect(career?.damage).toBe(1234);
		expect(career?.healing).toBe(400);
		const season = await seasonStats(A);
		expect(season?.kills).toBe(3);
		expect(season?.headshots).toBe(2);
		expect(season?.damage).toBe(1234);
		expect(season?.healing).toBe(400);
	});

	test("dev servers add no season stats", async () => {
		const sim = await simServer({ devSteamIds: [A], trust: "dev" });
		await joined(sim, A);
		sim.counter(A, "amount:damage", 500);
		sim.flushCounters(A);
		await sim.flush();
		await sim.drain();
		expect((await seasonStats(A))?.damage ?? 0).toBe(0);
	});
});

describe("season rev watch", () => {
	const seasonRev = async (fields: Record<string, unknown>) => {
		await handleChange({
			_id: {},
			clusterTime: { i: 1, t: 1_900_000_000 },
			fullDocument: { steamId: A },
			ns: { coll: "season_players" },
			operationType: "update",
			updateDescription: { updatedFields: fields },
		});
		const row = await GamePlayerRevModel.findOne({ steamId: A }).lean<{
			revs?: Record<string, string>;
		}>();
		return row?.revs?.season;
	};

	test("season stats do not send the section again, season XP does (#3454)", async () => {
		expect(
			await seasonRev({ "stats.damage": 900, "stats.kills": 3 })
		).toBeUndefined();
		expect(await seasonRev({ xp: 1200 })).toBe("1900000000000001");
	});
});
