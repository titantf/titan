// Playing on the map of a stadium you hold (#6994): 10% more XP for its holder
// and their guild, on that map only and for no longer than they hold it, never
// for the rewards that no boost raises, and a little food for the pets inside,
// once for a minute however many play.
//
// Run: bun test src/services/game/economy/stadium-play.test.ts
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { STADIUM_PLAY } from "@hype/contracts/pets/stadium-play";
import { GameServerModel, GuildMemberModel, PetStadiumModel } from "@hype/db";

import type { App } from "../../../app";
import {
	clearStadiumHolders,
	feedByPlay,
} from "../../inventory/pets/stadium-play";
import { makeGuild, openServer } from "../../inventory/pets/stadium-testing";
import { givePet } from "../../inventory/pets/testing";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import { clearBoostCache } from "./boosts";
import { profileOf } from "./economy.fixtures";
import { accrualOf, playerOf } from "./pet.fixtures";

const A = "76561198000004321";
const B = "76561198000000001";
const MAP = "pl_upward";
const HALF_HOUR = STADIUM_PLAY.feedMinutes * 60;
/** 20 XP: a whole number under every boost, and too little for a level. */
const MILLI = 20_000;

let app: App;
let sim: SimServer;

beforeAll(async () => {
	app = await setupGameTests(
		[
			"FoundEntry",
			"LoadoutSlot",
			"PetStadium",
			"PetStadiumDay",
			"PetStadiumReign",
		],
		{ rewardPlugins: true }
	);
}, 120_000);

async function join(options?: Parameters<typeof createSimServer>[1]) {
	sim = await createSimServer(app, options);
	const now = sim.now();
	sim.connect(A, "A", now - 560);
	sim.connect(B, "B", now - 560);
	await sim.flush();
	return now;
}

beforeEach(async () => {
	await clearGameDb();
	clearBoostCache();
	clearStadiumHolders();
	await openServer([MAP]);
});

/** `steamId` puts a pet in the stadium of the map. */
async function take(steamId: string): Promise<void> {
	const { id: pet } = await givePet(await playerOf(steamId));
	const { seq } = sim.emit("items.stadium.place", steamId, { map: MAP, pet });
	const { results } = await sim.flush();
	expect(results.get(sim.eventId(seq))).toMatchObject({ status: "applied" });
	clearStadiumHolders();
}

const score = async (steamId: string) => (await profileOf(steamId))?.score ?? 0;

/** What the same kills pay A and B, as A's part of B's. */
async function ratio(): Promise<number> {
	const before = [await score(A), await score(B)] as const;
	for (const id of [A, B]) {
		sim.counter(id, "xp:kill", MILLI);
		sim.flushCounters(id);
	}
	await sim.flush();
	const b = (await score(B)) - before[1];
	expect(b).toBeGreaterThan(0);
	return ((await score(A)) - before[0]) / b;
}

const inside = async () =>
	(await PetStadiumModel.findOne({ map: MAP }).lean())?.pets[0];

/** The pet inside has this food now. */
const setFood = (food: number, foodAt: Date) =>
	PetStadiumModel.updateOne(
		{ map: MAP },
		{ $set: { "pets.$[].food": food, "pets.$[].foodAt": foodAt } }
	);

describe("the XP of the holder", () => {
	test("is 10% more on the map, and nobody else's", async () => {
		await join();
		expect(await ratio()).toBe(1);
		await take(A);
		expect(await ratio()).toBeCloseTo(1 + STADIUM_PLAY.xpPct / 100, 6);
	});

	test("counts for the whole guild, and not for who left it", async () => {
		await join();
		const [a, b] = [await playerOf(A), await playerOf(B)];
		await makeGuild("PET", [b, a]);
		await take(B);
		// Both have it.
		expect(await ratio()).toBe(1);
		await GuildMemberModel.deleteOne({ userId: a.userId });
		expect(await ratio()).toBeCloseTo(1 / 1.1, 6);
	});

	test("ends when the last pet is home", async () => {
		await join();
		await take(A);
		await PetStadiumModel.updateOne(
			{ map: MAP },
			{ $set: { "pets.$[].homeAt": new Date(Date.now() - 1000) } }
		);
		clearStadiumHolders();
		expect(await ratio()).toBe(1);
	});

	test("is not paid on another map", async () => {
		await join();
		await take(A);
		await PetStadiumModel.updateOne({ map: MAP }, { map: "pl_badwater" });
		clearStadiumHolders();
		expect(await ratio()).toBe(1);
	});

	test("is not paid on a server where nobody can take one", async () => {
		await join();
		await take(A);
		await GameServerModel.updateOne(
			{ _id: sim.serverId },
			{ trust: "community" }
		);
		expect(await ratio()).toBe(1);
	});

	test("never raises what no boost raises", async () => {
		const { stadiumXpBoost } = await import("./stadium-play");
		const { UNBOOSTED_REASONS } = await import("./boosts");
		// It answers before it looks at anything.
		for (const reason of UNBOOSTED_REASONS) {
			expect(
				// biome-ignore lint/performance/noAwaitInLoops: one reason at a time
				await stadiumXpBoost({ reason } as Parameters<typeof stadiumXpBoost>[0])
			).toBe(1);
		}
	});
});

describe("food from play", () => {
	test("waits for half an hour of play, and a minute counts once", async () => {
		await join();
		await take(A);
		const now = new Date();
		await setFood(50, now);
		await feedByPlay(MAP, HALF_HOUR - 60, now);
		expect((await inside())?.food).toBe(50);
		// Another member, at the same time.
		await feedByPlay(MAP, HALF_HOUR - 60, now);
		expect((await inside())?.food).toBe(50);
		const later = new Date(now.getTime() + 60_000);
		await feedByPlay(MAP, 300, later);
		expect(await inside()).toMatchObject({ food: 51, foodAt: now });
		expect((await inside())?.homeAt.getTime()).toBe(
			now.getTime() + 51 * 15 * 60_000
		);
	});

	test("never goes over a full pet", async () => {
		await join();
		await take(A);
		const now = new Date();
		await setFood(100, now);
		await feedByPlay(MAP, HALF_HOUR, now);
		expect((await inside())?.food).toBe(100);
	});

	test("comes from the play time of the holder, not AFK and not from others", async () => {
		const now = await join();
		await take(A);
		const window = { from: now - 540, to: now };
		for (const id of [A, B]) {
			sim.counter(id, "playtime:red", 540);
			sim.flushCounters(id, window);
		}
		await sim.flush({ duplicate: true });
		expect((await accrualOf(A)).stadiumSec).toBe(240);
		expect((await accrualOf(B)).stadiumSec).toBeUndefined();
		const doc = await PetStadiumModel.findOne({ map: MAP }).lean();
		expect(doc?.play?.seconds).toBe(300);
	});
});
