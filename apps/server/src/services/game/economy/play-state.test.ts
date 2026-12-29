// One report of play time reads the player's state row and their session once,
// and saves each once (#4610), whatever counts in it: the daily limits, the
// pet, the eggs, the items and the rewards. All of it once when it is sent
// again, and none of it when a later part fails.
//
// Run: bun test src/services/game/economy/play-state.test.ts
import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { GamePlayerStateModel, mongoose } from "@hype/db";

import { onPlaytime } from "../players-chat";
import type { SimServer } from "../testing/sim";
import { A, setupEconomyTests, simServer } from "./economy.fixtures";
import { accrualOf, storedPet, wearPet } from "./pet.fixtures";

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
	mongoose.set("debug", false);
});

/** How long before now the player joined. */
const JOINED = 560;

/** A server with A on it for long enough to report 540 seconds. */
async function start() {
	const sim = await simServer();
	const now = sim.now();
	sim.connect(A, "Player", now - JOINED);
	await sim.flush();
	return { now, sim };
}

/** Queue one report over [from, to]. */
function report(
	sim: SimServer,
	counters: Record<string, number>,
	window: { from: number; to: number }
) {
	for (const [key, delta] of Object.entries(counters)) {
		sim.counter(A, key, delta);
	}
	sim.flushCounters(A, window);
}

const statusesOf = ({ results }: Awaited<ReturnType<SimServer["flush"]>>) =>
	[...results.values()].map(({ status }) => status);

async function totalsOf() {
	const state = await GamePlayerStateModel.findOne({ steamId: A }).lean<{
		daily?: { totals?: Record<string, number> };
	}>();
	return state?.daily?.totals ?? {};
}

const inTransaction = (args: readonly unknown[]): boolean =>
	args.some(
		(arg) =>
			typeof arg === "object" &&
			arg !== null &&
			"session" in arg &&
			Boolean(arg.session)
	);

/** What the queued report does in its transaction with these two rows. */
async function stepsOf(sim: SimServer) {
	const steps: Record<string, string[]> = {
		game_player_states: [],
		game_presences: [],
	};
	mongoose.set(
		"debug",
		(collection: string, method: string, ...args: unknown[]) => {
			if (inTransaction(args)) {
				steps[collection]?.push(method);
			}
		}
	);
	const flushed = await sim.flush();
	mongoose.set("debug", false);
	expect(statusesOf(flushed)).toEqual(["applied"]);
	return steps;
}

describe("one report of play time", () => {
	const once = ["findOne", "updateOne"];

	test("reads and saves the player's state and their session once", async () => {
		const { now, sim } = await start();
		await wearPet(A, { food: 80, xp: 0 });
		// Too short to pay anything: a payment has steps of its own.
		report(sim, { "playtime:red": 10 }, { from: now - 540, to: now - 530 });
		expect(await stepsOf(sim)).toEqual({
			game_player_states: once,
			game_presences: once,
		});
		expect(await accrualOf(A)).toMatchObject({
			econSeconds: 10,
			itemXp: 10,
			petEggSec: 10,
			petSec: 10,
		});
		// Damage of the same report does not need the row.
		report(
			sim,
			{ "amount:damage": 50, "playtime:red": 10 },
			{ from: now - 530, to: now - 520 }
		);
		expect(await stepsOf(sim)).toEqual({
			game_player_states: once,
			game_presences: once,
		});
		expect(await totalsOf()).toMatchObject({ "playtime:red": 20 });
		expect((await accrualOf(A)).petSec).toBe(20);
	});

	test("keeps what every part counted, once when it is sent again", async () => {
		const { now, sim } = await start();
		const pet = await wearPet(A, { food: 80, xp: 0 });
		report(sim, { "playtime:red": 540 }, { from: now - 540, to: now });
		await sim.flush({ duplicate: true });
		const until = now * 1000;
		expect(await accrualOf(A)).toMatchObject({
			econSeconds: 540,
			gemSec: 0,
			// Past five minutes: spent on what they wear.
			itemUntil: until,
			itemXp: 0,
			luckySec: 0,
			petEggSec: 540,
			petEggUntil: until,
			petSec: 0,
			petUntil: until,
			timeXpToday: 85,
			xpSec: 240,
		});
		expect(await totalsOf()).toMatchObject({ "playtime:red": 540 });
		expect((await storedPet(pet.id)).xp).toBe(9);
	});

	test("adds to the row that the kills of the same report change too", async () => {
		const { now, sim } = await start();
		report(
			sim,
			{ "playtime:red": 120, "xp:kill": 60_000 },
			{ from: now - 540, to: now - 420 }
		);
		await sim.flush();
		// 120 seconds and two kills of 30.
		expect(await accrualOf(A)).toMatchObject({ econSeconds: 120, itemXp: 180 });
		expect(await totalsOf()).toMatchObject({
			"playtime:red": 120,
			"xp:kill": 60_000,
		});
	});

	test("without play time still counts the daily limits", async () => {
		const { now, sim } = await start();
		report(sim, { "xp:kill": 30_000 }, { from: now - 540, to: now - 480 });
		await sim.flush();
		expect(await totalsOf()).toMatchObject({ "xp:kill": 30_000 });
	});

	test("changes nothing when a later part fails, and counts when it comes again", async () => {
		const { now, sim } = await start();
		const pet = await wearPet(A, { food: 80, xp: 0 });
		report(sim, { "playtime:red": 540 }, { from: now - 540, to: now });
		broken = true;
		expect(statusesOf(await sim.flush())).toEqual(["retry"]);
		expect((await accrualOf(A)).econSeconds).toBeUndefined();
		expect((await accrualOf(A)).petUntil).toBeUndefined();
		expect(await totalsOf()).toEqual({});
		expect((await storedPet(pet.id)).xp).toBe(0);

		broken = false;
		expect(statusesOf(await sim.flush())).toEqual(["applied"]);
		expect(await accrualOf(A)).toMatchObject({
			econSeconds: 540,
			petEggSec: 540,
			timeXpToday: 85,
		});
		expect(await totalsOf()).toMatchObject({ "playtime:red": 540 });
		expect((await storedPet(pet.id)).xp).toBe(9);
	});
});
