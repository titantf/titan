// Idle servers pay nothing for play (#1728): the rules of ./idle-server.ts, and
// the same counters and events sent by an idle and by a normal server. The
// contract and quest counters are in the suites of those domains.
import { describe, expect, test } from "bun:test";

import {
	ChallengeModel,
	LawModuleModel,
	ProfileModel,
	StoreItemModel,
	UserChallengeModel,
} from "@hype/db";

import {
	A,
	counters,
	join,
	resultOf,
	seedChallenges,
	setupSuite,
	suite,
} from "../challenges-contracts/challenges-contracts.fixtures";
import { createSimServer } from "../testing/sim";
import { idleLawCounts, paysForPlay, playPaysNothing } from "./idle-server";

setupSuite();

/** The next server of the test: an idle one, or one that is not. */
async function serverOf(tags: string[]) {
	suite.sim = await createSimServer(suite.app, { tags });
	return suite.sim;
}

const profile = () => ProfileModel.findOne({ steamId: A }).lean();

/** Nine minutes on the server, with these counters at the end. */
async function nineMinutes(tags: string[], values: Record<string, number>) {
	const sim = await serverOf(tags);
	const now = sim.now();
	sim.connect(A, undefined, now - 560);
	await sim.flush();
	for (const [key, delta] of Object.entries(values)) {
		sim.counter(A, key, delta);
	}
	sim.flushCounters(A, { from: now - 540, to: now });
	const row = sim.outbox.at(-1);
	const { results } = await sim.flush();
	const result = results.get(sim.eventId(row?.seq ?? 0));
	return resultOf<{ ignored?: string[] }>(result).ignored ?? [];
}

describe("rules", () => {
	test("the tag decides, in any case", () => {
		expect(playPaysNothing({ tags: ["idle"] })).toBe(true);
		expect(playPaysNothing({ tags: ["hk", "Sandbox"] })).toBe(true);
		expect(playPaysNothing({ tags: [] })).toBe(false);
		expect(playPaysNothing({ tags: ["mvm", "idle-rpg"] })).toBe(false);
	});

	test("only time played, what a player hands in and bowling pins count", () => {
		expect(idleLawCounts("play_time")).toBe(true);
		expect(idleLawCounts("finish_job_guild")).toBe(true);
		expect(idleLawCounts("newyear_show")).toBe(true);
		expect(idleLawCounts("bowl_pin")).toBe(true);
		expect(idleLawCounts("pet_play")).toBe(true);
		expect(idleLawCounts("pet_feed")).toBe(true);
		for (const code of ["kill", "win_round", "play_round", "xp", "damage"]) {
			expect(idleLawCounts(code)).toBe(false);
		}
	});

	test("of loot only the item for time played is no play", () => {
		const loot = (source: string) =>
			paysForPlay("economy.loot", { kind: "item", source });
		expect(loot("timer")).toBe(false);
		expect(loot("drop")).toBe(true);
		expect(paysForPlay("sidequests.complete", {})).toBe(true);
		expect(paysForPlay("economy.breakthrough", {})).toBe(true);
		expect(paysForPlay("store.showdown.win", {})).toBe(true);
		expect(paysForPlay("session.start", {})).toBe(false);
	});
});

describe("XP and stats of kills, assists, objectives and round wins", () => {
	const PLAY = {
		"stat:kills": 1,
		"xp:assist": 15_000,
		"xp:kill": 30_000,
		"xp:robotKill": 3250,
		"xp:roundComplete": 300_000,
		"xp:roundWon": 500_000,
		"xp:tankDestroyed": 50_000,
	};

	test("pay nothing on an idle server", async () => {
		const ignored = await nineMinutes(["idle"], PLAY);
		expect([...ignored].sort()).toEqual(Object.keys(PLAY).sort());
		const after = await profile();
		expect(after?.score ?? 0).toBe(0);
		expect(after?.stats?.kills ?? 0).toBe(0);
	});

	test("pay on a normal server", async () => {
		expect(await nineMinutes([], PLAY)).toEqual([]);
		const after = await profile();
		expect(after?.score).toBeGreaterThanOrEqual(898);
		expect(after?.stats?.kills).toBe(1);
	});

	test("time played still pays on an idle server", async () => {
		expect(await nineMinutes(["idle"], { "playtime:red": 540 })).toEqual([]);
		const idle = await profile();
		expect(idle?.score).toBeGreaterThan(0);
		expect(idle?.gems).toBeGreaterThan(0);
	});
});

describe("challenge progress", () => {
	async function progressOn(tags: string[]) {
		await serverOf(tags);
		const userId = await join(A);
		const { set, u1 } = await seedChallenges(userId, A);
		const taken = async (code: string, name: string) => {
			const law = await LawModuleModel.create({ code });
			const challenge = await ChallengeModel.create({
				lawModuleId: law._id,
				name,
				points: 100,
				setId: set._id,
				unlockAt: new Date(Date.now() - 1000),
			});
			return UserChallengeModel.create({
				challengeId: challenge._id,
				setId: set._id,
				steamId: A,
				userId,
			});
		};
		const time = await taken("play_time", "Gamma Time");
		const pins = await taken("bowl_pin", "Gamma Pins");
		counters(A, {
			[`challenge:${pins._id}`]: 6,
			[`challenge:${time._id}`]: 1,
			[`challenge:${u1}`]: 3,
		});
		await suite.sim.flush();
		const of = async (id: unknown) =>
			(await UserChallengeModel.findById(id).lean())?.progress ?? 0;
		return {
			kill: await of(u1),
			pins: await of(pins._id),
			time: await of(time._id),
		};
	}

	test("a kill moves nothing on an idle server, time played and pins do", async () => {
		expect(await progressOn(["idle"])).toEqual({ kill: 0, pins: 6, time: 1 });
	});

	test("all move on a normal server", async () => {
		expect(await progressOn([])).toEqual({ kill: 3, pins: 6, time: 1 });
	});
});

describe("breakthroughs", () => {
	async function breakthroughOn(tags: string[]) {
		const sim = await serverOf(tags);
		await join(A);
		const row = sim.emit("economy.breakthrough", A, {
			id: "galacticDestroyer",
		});
		const { results } = await sim.flush();
		return results.get(sim.eventId(row.seq));
	}

	test("a streak is refused on an idle server", async () => {
		expect(await breakthroughOn(["idle"])).toMatchObject({
			code: "IDLE_SERVER",
			status: "rejected",
		});
		expect((await profile())?.score ?? 0).toBe(0);
	});

	test("a streak pays on a normal server", async () => {
		expect((await breakthroughOn([]))?.status).toBe("applied");
	});
});

describe("drops", () => {
	async function lootOn(tags: string[], source: string) {
		const sim = await serverOf(tags);
		await join(A);
		await StoreItemModel.insertMany(
			["Common", "Uncommon", "Rare", "Epic", "Legendary"].map((quality) => ({
				name: `${quality} Hat`,
				price: 500,
				quality,
				type: "Cosmetic",
			}))
		);
		const row = sim.emit("economy.loot", A, { kind: "item", source });
		const { results } = await sim.flush();
		return results.get(sim.eventId(row.seq));
	}

	test("a drop is refused on an idle server", async () => {
		expect(await lootOn(["idle"], "drop")).toMatchObject({
			code: "IDLE_SERVER",
			status: "rejected",
		});
	});

	test("the item for time played is not", async () => {
		expect((await lootOn(["idle"], "timer"))?.status).toBe("applied");
	});

	test("a drop pays on a normal server", async () => {
		expect((await lootOn([], "drop"))?.status).toBe("applied");
	});
});
