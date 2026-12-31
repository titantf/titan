// Battle streak (#151): a day counts with enough active play and kills, pays
// once through the reward kernel under duplicated and concurrent delivery, and
// a missed day resets it. AFK time, idle and community servers do not count.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import {
	type BattleStreak,
	ROBOTS_PER_KILL,
} from "@hype/contracts/progression";
import {
	GamePlayerSocialModel,
	GamePlaytimeDayModel,
	LedgerEntryModel,
} from "@hype/db";

import type { App } from "../../../app";
import { doc } from "../../../testing/docs";
import { createSimServer, type SimServer } from "../testing/sim";
import {
	BATTLE_STREAK,
	battleKills,
	battleStreakGems,
	battleStreakOf,
	isBattleDay,
	streakDaysAt,
} from "./battle-streak";
import { MAX_SECONDS_PER_DAY } from "./playtime";
import { A, getJson, resetPlayersChat, setupPlayersChat } from "./testing";
import { bucketExpiresAt, daysBefore, utcDay } from "./util";

const MIN_SECONDS = BATTLE_STREAK.minActiveMinutes * 60;
const { minKills } = BATTLE_STREAK;

let app: App;

beforeAll(async () => {
	app = await setupPlayersChat();
}, 120_000);

beforeEach(resetPlayersChat);

async function connected(
	options: Parameters<typeof createSimServer>[1] = {}
): Promise<SimServer> {
	const sim = await createSimServer(app, options);
	sim.connect(A, undefined, sim.now() - 15);
	await sim.flush();
	return sim;
}

/** What the player did today before the flush under test. */
async function seedToday(active: number, kills: number) {
	const day = utcDay(new Date());
	await GamePlaytimeDayModel.create({
		active,
		day,
		expiresAt: bucketExpiresAt(day),
		kills,
		red: active,
		steamId: A,
		total: active,
	});
}

/** A streak of `days` whose last day was `ago` days ago. */
const seedStreak = (days: number, ago: number) =>
	GamePlayerSocialModel.updateOne(
		{ steamId: A },
		{ $set: { battleStreak: { day: daysBefore(new Date(), ago), days } } },
		{ upsert: true }
	);

/** Ten seconds on red and one kill. */
function play(sim: SimServer) {
	sim.counter(A, "playtime:red", 10);
	sim.counter(A, "stat:kills", 1);
	sim.flushCounters(A);
}

const paid = async () =>
	(await LedgerEntryModel.find({ reason: "game:streak.day" }).lean()).map(
		(row) => [row.currency, row.delta]
	);

const streak = () => battleStreakOf(A, new Date());

describe("rules", () => {
	const now = new Date("2026-12-24T12:00:00.000Z");

	test("a missed day resets, today is not missed yet", () => {
		expect(streakDaysAt({ day: "2026-12-24", days: 4 }, now)).toBe(4);
		expect(streakDaysAt({ day: "2026-12-23", days: 4 }, now)).toBe(4);
		expect(streakDaysAt({ day: "2026-12-22", days: 4 }, now)).toBe(0);
	});

	test("a record from before the streak reads as 0", () => {
		expect(streakDaysAt(undefined, now)).toBe(0);
		expect(streakDaysAt(null, now)).toBe(0);
		expect(streakDaysAt({}, now)).toBe(0);
		expect(streakDaysAt({ day: "", days: 0 }, now)).toBe(0);
	});

	test("a day needs the play and the kills", () => {
		expect(isBattleDay({ active: MIN_SECONDS, kills: minKills })).toBe(true);
		expect(isBattleDay({ active: MIN_SECONDS - 1, kills: minKills })).toBe(
			false
		);
		expect(isBattleDay({ active: MIN_SECONDS, kills: minKills - 1 })).toBe(
			false
		);
		expect(isBattleDay({})).toBe(false);
	});

	test("robots count for a part of a kill, whole kills only", () => {
		const robots = minKills * ROBOTS_PER_KILL;
		expect(isBattleDay({ active: MIN_SECONDS, robots })).toBe(true);
		expect(isBattleDay({ active: MIN_SECONDS, robots: robots - 1 })).toBe(
			false
		);
		expect(battleKills({ kills: 2, robots: 3 * ROBOTS_PER_KILL - 1 })).toBe(4);
		expect(battleKills(null)).toBe(0);
	});

	test("the reward grows with the days and stops at the cap", () => {
		expect([1, 2, 7, 8].map(battleStreakGems)).toEqual([5, 10, 35, 35]);
	});
});

describe("counting a day", () => {
	test("both minimums reached: day 1, paid once, also when sent twice", async () => {
		const sim = await connected();
		await seedToday(MIN_SECONDS - 5, minKills - 1);
		play(sim);
		await sim.flush({ duplicate: true });
		expect(await streak()).toMatchObject({
			activeMinutes: BATTLE_STREAK.minActiveMinutes,
			days: 1,
			doneToday: true,
			gems: 5,
			kills: minKills,
		});
		expect(await paid()).toEqual([["gems", 5]]);
		// More play on the same day pays nothing more.
		play(sim);
		await sim.flush();
		expect((await streak()).days).toBe(1);
		expect(await paid()).toEqual([["gems", 5]]);
	});

	test("an MvM player earns the day with robots only, paid once", async () => {
		const sim = await connected();
		await seedToday(MIN_SECONDS, 0);
		const shoot = async (robots: number) => {
			sim.counter(A, "stat:robotKills", robots);
			sim.flushCounters(A);
			await sim.flush({ duplicate: true });
		};
		await shoot(minKills * ROBOTS_PER_KILL - 1);
		expect(await streak()).toMatchObject({
			doneToday: false,
			kills: minKills - 1,
		});
		expect(await paid()).toEqual([]);
		await shoot(1);
		expect(await streak()).toMatchObject({
			days: 1,
			doneToday: true,
			kills: minKills,
		});
		await shoot(ROBOTS_PER_KILL);
		expect(await paid()).toEqual([["gems", 5]]);
	});

	test("the play that comes after the robots counts the day too", async () => {
		const sim = await connected();
		await seedToday(MIN_SECONDS - 5, 0);
		await GamePlaytimeDayModel.updateOne(
			{ steamId: A },
			{ $set: { robots: minKills * ROBOTS_PER_KILL } }
		);
		sim.counter(A, "playtime:red", 10);
		sim.flushCounters(A);
		await sim.flush();
		expect(await streak()).toMatchObject({ days: 1, doneToday: true });
		expect(await paid()).toEqual([["gems", 5]]);
	});

	test("racing copies of the flush pay once", async () => {
		const sim = await connected();
		await seedToday(MIN_SECONDS, minKills - 1);
		play(sim);
		await sim.flush({ concurrent: 4 });
		await sim.drain();
		expect((await streak()).kills).toBe(minKills);
		expect(await paid()).toEqual([["gems", 5]]);
	});

	test("the kills of a report without counted play time are kept", async () => {
		const sim = await connected();
		await seedToday(MIN_SECONDS, minKills - 1);
		// A whole day is played already: no second of this report counts.
		await GamePlaytimeDayModel.updateOne(
			{ steamId: A },
			{ $set: { total: MAX_SECONDS_PER_DAY } }
		);
		play(sim);
		await sim.flush({ duplicate: true });
		expect(await GamePlaytimeDayModel.findOne({ steamId: A }).lean()).toEqual(
			expect.objectContaining({
				active: MIN_SECONDS,
				kills: minKills,
				total: MAX_SECONDS_PER_DAY,
			})
		);
		expect(await paid()).toEqual([["gems", 5]]);
	});

	test("the day after goes on, up to the capped reward", async () => {
		const sim = await connected();
		await seedStreak(2, 1);
		await seedToday(MIN_SECONDS, minKills);
		expect(await streak()).toMatchObject({
			days: 2,
			doneToday: false,
			gems: 15,
		});
		play(sim);
		await sim.flush();
		expect(await streak()).toMatchObject({
			days: 3,
			doneToday: true,
			gems: 15,
		});
		expect(await paid()).toEqual([["gems", 15]]);
	});

	test("a long streak pays the cap", async () => {
		const sim = await connected();
		await seedStreak(20, 1);
		await seedToday(MIN_SECONDS, minKills);
		play(sim);
		await sim.flush();
		expect((await streak()).days).toBe(21);
		expect(await paid()).toEqual([["gems", 35]]);
	});

	test("after a missed day it starts again at day 1", async () => {
		const sim = await connected();
		await seedStreak(6, 2);
		await seedToday(MIN_SECONDS, minKills);
		expect(await streak()).toMatchObject({ days: 0, gems: 5 });
		play(sim);
		await sim.flush();
		expect(await streak()).toMatchObject({ days: 1, doneToday: true });
		expect(await paid()).toEqual([["gems", 5]]);
	});

	test("play without the kills, or kills without the play, is not enough", async () => {
		const sim = await connected();
		await seedToday(MIN_SECONDS, 0);
		play(sim);
		await sim.flush();
		expect(await streak()).toMatchObject({ days: 0, doneToday: false });
		await GamePlaytimeDayModel.updateOne(
			{ steamId: A },
			{ $set: { active: 0, kills: minKills } }
		);
		play(sim);
		await sim.flush();
		expect(await streak()).toMatchObject({ days: 0, doneToday: false });
		expect(await paid()).toEqual([]);
	});
});

describe("what does not count", () => {
	test("AFK seconds and time as a spectator", async () => {
		const sim = await connected();
		sim.counter(A, "playtime:red", 10);
		sim.counter(A, "playtime:spectator", 5);
		sim.counter(A, "playtime:afk", 4);
		sim.flushCounters(A);
		await sim.flush();
		const day = await GamePlaytimeDayModel.findOne({ steamId: A }).lean();
		expect(day).toMatchObject({ active: 6, afk: 4, kills: 0, total: 15 });
	});

	test.each([
		["an idle server", { tags: ["idle"] }],
		["a community server", { trust: "community" }],
	] as const)("play on %s", async (_name, options) => {
		const sim = await connected({
			tags: "tags" in options ? [...options.tags] : [],
			trust: "trust" in options ? options.trust : "official",
		});
		await seedToday(MIN_SECONDS - 5, minKills - 1);
		play(sim);
		await sim.flush();
		const day = await GamePlaytimeDayModel.findOne({ steamId: A }).lean();
		expect(day).toMatchObject({
			active: MIN_SECONDS - 5,
			kills: minKills - 1,
		});
		expect(await streak()).toMatchObject({ days: 0, doneToday: false });
		expect(await paid()).toEqual([]);
	});
});

describe("where it shows", () => {
	test("!today: a player without a streak sees 0 and what a day needs", async () => {
		const sim = await connected();
		const { body, status } = await getJson<{ battleStreak: BattleStreak }>(
			sim,
			`/players/${A}/today`
		);
		expect(status).toBe(200);
		expect(body.battleStreak).toEqual({
			activeMinutes: 0,
			days: 0,
			doneToday: false,
			gems: 5,
			kills: 0,
			maxGems: 35,
			minKills,
			minMinutes: BATTLE_STREAK.minActiveMinutes,
		});
	});

	test("the docs page has the same numbers", () => {
		const page = doc("progression/dailies.mdx");
		expect(page).toContain(
			`**${BATTLE_STREAK.minActiveMinutes} minutes** of play and **${minKills} kills**`
		);
		expect(page).toContain(`every **${ROBOTS_PER_KILL} robots**`);
		expect(page).toContain(`**N × ${BATTLE_STREAK.gemsPerDay} gems**`);
		const gems = [1, 2, 3, 4, 5, 6, 7].map(battleStreakGems).join(" | ");
		expect(page).toContain(`| Gems | ${gems} |`);
	});
});
