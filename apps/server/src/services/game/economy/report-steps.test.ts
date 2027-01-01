// How often one report of the game goes to the database (#1459). The steps of a
// transaction run one after another, so each one more makes the save slower.
import { afterEach, describe, expect, test } from "bun:test";
import {
	GamePlaytimeDayModel,
	mongoose,
	ProfileModel,
	SeasonPlayerModel,
	XpEntryModel,
} from "@hype/db";

import { DAY_MS, daysBefore } from "../players-chat/util";
import { weekStamp } from "../players-chat/weekly-claim";
import type { SimServer } from "../testing/sim";
import {
	A,
	joined,
	profileOf,
	setupEconomyTests,
	simServer,
} from "./economy.fixtures";

setupEconomyTests();

afterEach(() => {
	mongoose.set("debug", false);
});

const inTransaction = (args: readonly unknown[]): boolean =>
	args.some(
		(arg) =>
			typeof arg === "object" &&
			arg !== null &&
			"session" in arg &&
			Boolean(arg.session)
	);

/** Saves one report and returns its steps in the transaction. */
async function stepsOf(
	sim: SimServer,
	counters: Record<string, number>
): Promise<string[]> {
	for (const [key, delta] of Object.entries(counters)) {
		sim.counter(A, key, delta);
	}
	sim.flushCounters(A);
	const steps: string[] = [];
	mongoose.set(
		"debug",
		(collection: string, method: string, ...args: unknown[]) => {
			if (inTransaction(args)) {
				steps.push(`${collection}.${method}`);
			}
		}
	);
	const { results } = await sim.flush();
	mongoose.set("debug", false);
	expect([...results.values()].map((r) => r.status)).toEqual(["applied"]);
	return steps;
}

const countOf = (steps: readonly string[], collection: string) =>
	steps.filter((step) => step.startsWith(`${collection}.`)).length;

describe("steps of one report", () => {
	test("XP for three things takes no more steps than XP for one", async () => {
		const sim = await simServer();
		await joined(sim, A);
		// The first XP of a player opens the season and their rows.
		await stepsOf(sim, { "xp:kill": 30_000 });
		const one = await stepsOf(sim, { "xp:kill": 30_000 });
		const before = (await profileOf(A))?.score ?? 0;
		const rows = await XpEntryModel.countDocuments({});
		const three = await stepsOf(sim, {
			"xp:assist": 15_000,
			"xp:kill": 30_000,
			"xp:kill:afk": 30_000,
		});
		expect(one.length).toBeGreaterThan(0);
		expect(three.length).toBe(one.length);
		const after = await profileOf(A);
		const paid = (after?.score ?? 0) - before;
		expect(paid).toBeGreaterThanOrEqual(75);
		// One row in the XP history, and the season has the same XP.
		expect(await XpEntryModel.countDocuments({})).toBe(rows + 1);
		const last = await XpEntryModel.findOne({}).sort({ _id: -1 }).lean();
		expect(last).toMatchObject({ balanceAfter: after?.score, delta: paid });
		const season = await SeasonPlayerModel.findOne({ steamId: A }).lean();
		expect(season?.xp).toBe(after?.score);
	});

	test("stats and amounts of one report are saved together", async () => {
		const sim = await simServer();
		await joined(sim, A);
		await stepsOf(sim, { "stat:deaths": 1 });
		const alone = await stepsOf(sim, { "stat:deaths": 1 });
		const both = await stepsOf(sim, {
			"amount:damage": 500,
			"amount:nope": 1,
			"stat:deaths": 1,
		});
		expect(both.length).toBe(alone.length);
		expect((await profileOf(A))?.stats).toMatchObject({
			damage: 500,
			deaths: 3,
		});
		const season = await SeasonPlayerModel.findOne({ steamId: A }).lean();
		expect(season?.stats).toMatchObject({ damage: 500, deaths: 3 });
		// Amounts without stats are still saved.
		await stepsOf(sim, { "amount:damage": 250 });
		expect((await profileOf(A))?.stats).toMatchObject({ damage: 750 });
	});

	test("playtime reads the week once, however many weekly rewards are claimed", async () => {
		const sim = await simServer();
		await joined(sim, A);
		await stepsOf(sim, { "playtime:red": 5 });
		const fresh = await stepsOf(sim, { "playtime:red": 5 });
		// One write; the week is read before the transaction.
		expect(countOf(fresh, "game_playtime_days")).toBe(1);
		const now = new Date();
		await GamePlaytimeDayModel.create({
			day: daysBefore(now, 1),
			expiresAt: new Date(now.getTime() + DAY_MS),
			steamId: A,
			total: 60 * 3600,
		});
		await ProfileModel.updateOne(
			{ steamId: A },
			{ $set: { "weekly.h15": 1, "weekly.h30": 1, "weekly.h5": 1 } }
		);
		const claimed = await stepsOf(sim, { "playtime:red": 5 });
		expect(countOf(claimed, "game_playtime_days")).toBe(1);
		expect(countOf(claimed, "profiles")).toBe(countOf(fresh, "profiles") + 1);
		// Claimed this week: the profile of the event already says so.
		const week = weekStamp(new Date());
		await ProfileModel.updateOne(
			{ steamId: A },
			{ $set: { "weekly.h15": week, "weekly.h30": week, "weekly.h5": week } }
		);
		const known = await stepsOf(sim, { "playtime:red": 5 });
		expect(countOf(known, "profiles")).toBe(countOf(fresh, "profiles"));
	});

	test("the worn pet and the starting credits are looked up before the transaction", async () => {
		const sim = await simServer();
		await joined(sim, A);
		const steps = await stepsOf(sim, { "playtime:red": 5 });
		expect(countOf(steps, "game_playtime_days")).toBe(1);
		for (const row of ["loadout_presets", "store_loadout", "welcome_boosts"]) {
			expect(countOf(steps, row)).toBe(0);
		}
	});

	test("close to the limit of a day the week is read in the transaction", async () => {
		const sim = await simServer();
		await joined(sim, A);
		await stepsOf(sim, { "playtime:red": 5 });
		await GamePlaytimeDayModel.updateOne(
			{ steamId: A },
			{ $set: { total: 86_398 } }
		);
		// The rewards of these hours were claimed already.
		const week = weekStamp(new Date());
		await ProfileModel.updateOne(
			{ steamId: A },
			{ $set: { "weekly.h15": week, "weekly.h30": week, "weekly.h5": week } }
		);
		const steps = await stepsOf(sim, { "playtime:red": 5 });
		expect(countOf(steps, "game_playtime_days")).toBe(2);
		const day = await GamePlaytimeDayModel.findOne({ steamId: A }).lean();
		expect(day?.total).toBe(86_400);
	});
});
