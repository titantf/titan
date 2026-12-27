// Section `limits` (#2943): what is left of the daily XP limit for finished
// missions, as the game reads it, against the XP that is really paid.
//
// Run: TEST_DATABASE_URL=mongodb://127.0.0.1:27017/hype_test_game_economy?replicaSet=rs0 \
//      bun test src/services/game/economy/day-limits.test.ts
import { describe, expect, test } from "bun:test";
import { GamePlayerStateModel } from "@hype/db";
import {
	catalogue,
	type DayLimitsSection,
	ECONOMY_XP_BASE,
} from "@hype/game-contract";
import { dayLimits, MISSION_XP_KEY } from "../core/day-limits";
import {
	A,
	joined,
	profileOf,
	setupEconomyTests,
	simServer,
} from "./economy.fixtures";

setupEconomyTests();

const MISSION = ECONOMY_XP_BASE.missionCompleted * 1000;
const PER_DAY =
	(catalogue.xpReasons.get("missionCompleted")?.capPerDay ?? 0) / MISSION;
const today = () => new Date().toISOString().slice(0, 10);

type Sim = Awaited<ReturnType<typeof simServer>>;

/** The player finished `missions` missions on `day` before now. */
const played = (missions: number, day: string) =>
	GamePlayerStateModel.updateOne(
		{ steamId: A },
		{
			$set: {
				daily: { day, totals: { [MISSION_XP_KEY]: missions * MISSION } },
			},
		},
		{ upsert: true }
	);

async function limitsOf(sim: Sim) {
	const snap = await sim.snapshot(A, { sections: ["limits"] });
	const sections = snap.body?.sections as
		| { limits: DayLimitsSection }
		| undefined;
	return sections?.limits;
}

/** One more finished mission: the XP it paid and the hot values of the answer. */
async function finishMission(sim: Sim) {
	const before = (await profileOf(A))?.score ?? 0;
	sim.counter(A, MISSION_XP_KEY, MISSION);
	sim.flushCounters(A);
	const { responses } = await sim.flush();
	const hot = responses.find((r) => r.body?.hot[A])?.body?.hot[A];
	return { hot, xp: ((await profileOf(A))?.score ?? 0) - before };
}

describe("section limits", () => {
	test("the last mission of the day is paid and leaves nothing; the next one pays nothing and says so", async () => {
		const sim = await simServer();
		await joined(sim, A);
		await played(PER_DAY - 1, today());
		expect((await limitsOf(sim))?.missionXpLeft).toBe(MISSION);

		const last = await finishMission(sim);
		expect(last.xp).toBeGreaterThan(0);
		expect(last.hot).toMatchObject({ "limits.missionXpLeft": "0" });
		expect((await limitsOf(sim))?.missionXpLeft).toBe(0);

		const over = await finishMission(sim);
		expect(over.xp).toBe(0);
		expect(over.hot).toMatchObject({ "limits.missionXpLeft": "0" });
	});

	test("a player without missions, and one with a full day yesterday, has the whole limit", async () => {
		const sim = await simServer();
		await joined(sim, A);
		expect((await limitsOf(sim))?.missionXpLeft).toBe(PER_DAY * MISSION);
		await played(PER_DAY, "2020-01-01");
		expect((await limitsOf(sim))?.missionXpLeft).toBe(PER_DAY * MISSION);
	});

	test("other XP leaves the limit alone", async () => {
		const sim = await simServer();
		await joined(sim, A);
		sim.counter(A, "xp:kill", 30_000);
		sim.flushCounters(A);
		const { responses } = await sim.flush();
		const hot = responses.find((r) => r.body?.hot[A])?.body?.hot[A] ?? {};
		expect(Object.keys(hot).filter((k) => k.startsWith("limits."))).toEqual([]);
	});

	test("resetsAt is the next UTC midnight", () => {
		const at = (iso: string) => dayLimits({}, new Date(iso)).resetsAt * 1000;
		const midnight = Date.parse("2026-12-28T00:00:00Z");
		expect(at("2026-12-27T00:00:00Z")).toBe(midnight);
		expect(at("2026-12-27T23:59:59.999Z")).toBe(midnight);
	});
});
