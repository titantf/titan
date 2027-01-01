// A small report of the game (amounts and play time, or those with stats and
// XP) saves each row it adds to once (#4610, #4611): the player's season and
// their day of play. Their session and profile are not read again for the
// boosts and the pet. Sent twice, or by two at once, it counts once.
//
// Run: bun test src/services/game/economy/report-once.test.ts
import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { GamePlaytimeDayModel, SeasonPlayerModel } from "@hype/db";

import { onPlaytime } from "../players-chat";
import type { SimServer } from "../testing/sim";
import { stepsDuring, timesOf } from "../testing/steps";
import { A, profileOf, setupEconomyTests, simServer } from "./economy.fixtures";

setupEconomyTests();

/** Makes the last listener of the play time fail. */
let broken = false;

beforeAll(() => {
	onPlaytime(() =>
		broken ? Promise.reject(new Error("a part failed")) : Promise.resolve()
	);
});

afterEach(() => {
	broken = false;
});

const SMALL = { "amount:damage": 50, "playtime:red": 10 };
const FULL = { ...SMALL, "stat:kills": 1, "xp:kill": 30_000 };

/** A server with A on it for long enough to report twice. */
async function start() {
	const sim = await simServer();
	const now = sim.now();
	sim.connect(A, "Player", now - 560);
	await sim.flush();
	/** Queue the `n`th report of ten seconds. */
	const queue = (n: number, counters: Record<string, number>) => {
		for (const [key, delta] of Object.entries(counters)) {
			sim.counter(A, key, delta);
		}
		const from = now - 540 + n * 10;
		sim.flushCounters(A, { from, to: from + 10 });
	};
	return { queue, sim };
}

const statusesOf = ({ results }: Awaited<ReturnType<SimServer["flush"]>>) =>
	[...results.values()].map(({ status }) => status);

/** The steps of the queued report in its transaction. */
const stepsOf = (sim: SimServer) =>
	stepsDuring(async () => {
		expect(statusesOf(await sim.flush())).toEqual(["applied"]);
	});

const countOf = (steps: readonly string[], collection: string) =>
	steps.filter((step) => step.startsWith(`${collection}.`)).length;

const seasonOf = () => SeasonPlayerModel.findOne({ steamId: A }).lean();
const dayOf = () => GamePlaytimeDayModel.findOne({ steamId: A }).lean();

describe("one small report", () => {
	test("with amounts and play time saves the season once", async () => {
		const { queue, sim } = await start();
		// The first report opens the season and the rows of the player.
		queue(0, SMALL);
		await sim.flush();
		queue(1, SMALL);
		const steps = await stepsOf(sim);
		expect(countOf(steps, "season_players")).toBe(1);
		// The pet they wear is looked up with the profile of the event.
		expect(timesOf(steps, "profiles.findOne")).toBe(0);
		expect((await seasonOf())?.stats).toMatchObject({
			damage: 100,
			timePlayed: 20,
		});
	});

	test("with stats and XP too saves the season and the day once", async () => {
		const { queue, sim } = await start();
		queue(0, FULL);
		await sim.flush();
		queue(1, FULL);
		const steps = await stepsOf(sim);
		expect(countOf(steps, "season_players")).toBe(1);
		// One write; the hours of the week were read before.
		expect(countOf(steps, "game_playtime_days")).toBe(1);
		// The XP boosts use the session that the report read.
		expect(timesOf(steps, "game_presences.findOne")).toBe(1);
		expect(timesOf(steps, "game_presences.updateOne")).toBe(1);

		const season = await seasonOf();
		expect(season?.stats).toMatchObject({
			damage: 100,
			kills: 2,
			timePlayed: 20,
		});
		expect(season?.xp).toBeGreaterThan(0);
		expect(season?.xp).toBe((await profileOf(A))?.score);
		expect(await dayOf()).toMatchObject({ active: 20, kills: 2, total: 20 });
	});

	test("with stats only still counts them for the season and the day", async () => {
		const { queue, sim } = await start();
		queue(0, { "stat:kills": 1, "stat:robotKills": 2 });
		await sim.flush();
		expect((await seasonOf())?.stats).toMatchObject({
			kills: 1,
			robotKills: 2,
		});
		expect(await dayOf()).toMatchObject({ kills: 1, robots: 2 });
	});
});

describe("the parts that are saved together", () => {
	/** What one full report leaves behind. */
	async function expectOnce() {
		const season = await seasonOf();
		expect(season?.stats).toMatchObject({
			damage: 50,
			kills: 1,
			timePlayed: 10,
		});
		expect(season?.xp).toBe((await profileOf(A))?.score);
		expect(await dayOf()).toMatchObject({ active: 10, kills: 1, total: 10 });
	}

	test("count once when the report is sent twice", async () => {
		const { queue, sim } = await start();
		queue(0, FULL);
		await sim.flush({ duplicate: true });
		await expectOnce();
	});

	test("count once when copies of the report race", async () => {
		const { queue, sim } = await start();
		queue(0, FULL);
		await sim.flush({ concurrent: 4 });
		await sim.drain();
		await expectOnce();
	});

	test("are not saved when a later part fails, and count when it comes again", async () => {
		const { queue, sim } = await start();
		queue(0, FULL);
		broken = true;
		expect(statusesOf(await sim.flush())).toEqual(["retry"]);
		expect(await seasonOf()).toBeNull();
		expect(await dayOf()).toBeNull();

		broken = false;
		expect(statusesOf(await sim.flush())).toEqual(["applied"]);
		await expectOnce();
	});
});
