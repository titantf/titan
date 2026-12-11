// Economy domain suite (ARCHITECTURE.md §14.1 "every domain"): xp/stat
// counters, season XP, level-up rewards and playtime-derived rewards, each
// under duplicate, lost-response and concurrent delivery. economy.loot,
// supply faucets, sections and read endpoints are in economy-loot.test.ts;
// the shared harness in economy.fixtures.ts.
//
// Run: TEST_DATABASE_URL=mongodb://127.0.0.1:27017/hype_test_game_economy?replicaSet=rs0 \
//      bun test src/services/game/economy

import { describe, expect, test } from "bun:test";
import {
	GamePlayerStateModel,
	InventoryItemModel,
	ProfileModel,
	SeasonModel,
	SeasonPlayerModel,
	XpDayModel,
} from "@hype/db";
import { progressInLevel } from "@hype/game-contract";
import {
	clearBoostCache,
	gemsPerDrop,
	luckyPerCoin,
	serverBoostState,
} from "./boosts";
import { localTime, utcDayKey } from "./clock";
import {
	A,
	bonusPct,
	boosted,
	joined,
	ledger,
	profileOf,
	resultOf,
	seedChests,
	serverCtx,
	setupEconomyTests,
	simServer,
} from "./economy.fixtures";

setupEconomyTests();

/* ------------------------------- xp counters ------------------------------- */

describe("xp counters", () => {
	test("base XP is boosted server-side; duplicate and concurrent deliveries apply once", async () => {
		const sim = await simServer();
		await joined(sim, A);
		sim.counter(A, "xp:kill", 30_000);
		sim.counter(A, "xp:assist", 15_000);
		sim.flushCounters(A);
		const row = sim.outbox.at(-1);
		const { responses } = await sim.flush({ concurrent: 4 });
		const statuses = resultOf(sim, responses, row?.seq ?? 0).map(
			(r) => r?.status
		);
		expect(statuses.filter((s) => s === "applied")).toHaveLength(1);
		await sim.drain();
		const pct = await bonusPct(sim, A, new Date((row?.occurredAt ?? 0) * 1000));
		const score = (await profileOf(A))?.score ?? 0;
		expect(score).toBe(Math.floor((45_000 * (100 + pct)) / 100 / 1000));
		// The response carried hot values (no snapshot refetch needed).
		const { responses: again } = await sim.flush();
		expect(again).toHaveLength(0);
		const replay = await sim.postBatch(sim.batchBody([row as never]));
		expect(replay.body?.results[0]?.status).toBe("duplicate");
		expect((await profileOf(A))?.score).toBe(score);
		// The profile graph's day row carries the same XP, counted once, on
		// the UTC day the server received it.
		const days = await XpDayModel.find({ steamId: A }).lean();
		expect(days.map((d) => [d.date, d.xp])).toEqual([
			[utcDayKey(new Date()), score],
		]);
	});

	test("over-cap deltas are clamped (plausibility)", async () => {
		const sim = await simServer();
		// The allowance is cumulative per session: started 15 s before the flush.
		const start = sim.now() - 15;
		sim.connect(A, undefined, start);
		await sim.flush();
		sim.counter(A, "xp:kill", 30_000 * 10_000);
		sim.flushCounters(A, { from: start, to: start + 15 });
		const row = sim.outbox.at(-1);
		const { results } = await sim.flush();
		const r = results.get(sim.eventId(row?.seq ?? 0));
		expect((r?.result as { clamped: string[] } | undefined)?.clamped).toEqual([
			"xp:kill",
		]);
		// 30 kills/min × 15 s of session + 1 min burst = 37.5 kills → 1 125 base XP.
		const pct = await bonusPct(sim, A, new Date((row?.occurredAt ?? 0) * 1000));
		expect((await profileOf(A))?.score).toBe(boosted(1125, pct));
	});

	test("dev servers grant no XP (legacy g_bIsDev)", async () => {
		const sim = await simServer({ devSteamIds: [A], trust: "dev" });
		await joined(sim, A);
		sim.counter(A, "xp:kill", 30_000);
		sim.flushCounters(A);
		await sim.flush();
		expect((await profileOf(A))?.score).toBe(0);
		expect(await SeasonPlayerModel.countDocuments({ steamId: A })).toBe(0);
	});
});

/* ------------------------------- season XP ------------------------------- */

describe("season XP (reward kernel)", () => {
	const seasonXpOf = async (steamId: string) =>
		(await SeasonPlayerModel.findOne({ steamId }).lean())?.xp ?? 0;

	test("boosted XP counters add the same XP to the current season, with hot values and no wallet line", async () => {
		const sim = await simServer();
		await joined(sim, A);
		await ProfileModel.updateOne({ steamId: A }, { $set: { country: "SG" } });
		const ledgerBefore = await ledger(A);
		sim.counter(A, "xp:kill", 30_000);
		sim.flushCounters(A);
		const { responses } = await sim.flush({ concurrent: 3 });
		await sim.drain();
		const p = await profileOf(A);
		expect(p?.score).toBeGreaterThan(0);
		// Same whole XP as the score, after boosts, once.
		expect(await seasonXpOf(A)).toBe(p?.score ?? -1);
		const row = await SeasonPlayerModel.findOne({ steamId: A }).lean();
		expect(row).toMatchObject({ country: "SG", season: 1 });
		const season = await SeasonModel.findOne({ number: 1 }).lean();
		expect(season?.status).toBe("active");
		const hot = responses.find((r) => r.body?.hot[A])?.body?.hot[A];
		const level = progressInLevel(p?.score ?? 0);
		expect(hot).toMatchObject({
			"season.level": String(level.level),
			"season.xp": String(p?.score),
			"season.xpIntoLevel": String(level.xpIntoLevel),
		});
		// Season XP adds no credits or gems.
		expect(await ledger(A)).toBe(ledgerBefore);
	});

	test("Time Played XP (playtime) also counts", async () => {
		const sim = await simServer();
		const now = sim.now();
		sim.connect(A, "Player", now - 560);
		await sim.flush();
		sim.counter(A, "playtime:red", 540);
		sim.flushCounters(A, { from: now - 540, to: now });
		await sim.flush();
		const score = (await profileOf(A))?.score ?? 0;
		expect(score).toBeGreaterThan(0);
		expect(await seasonXpOf(A)).toBe(score);
	});

	test("the season section shows the latest season and the player's level", async () => {
		const sim = await simServer();
		await joined(sim, A);
		const empty = await sim.snapshot(A, { sections: ["season"] });
		expect(
			(empty.body?.sections as { season: unknown } | undefined)?.season
		).toBeNull();
		sim.counter(A, "xp:kill", 30_000);
		sim.flushCounters(A);
		await sim.flush();
		const xp = await seasonXpOf(A);
		const season = await SeasonModel.findOne({ number: 1 }).lean();
		const snap = await sim.snapshot(A, { sections: ["season"] });
		expect(snap.status).toBe(200);
		const p = progressInLevel(xp);
		expect(
			(snap.body?.sections as { season: unknown } | undefined)?.season
		).toEqual({
			endsAt: Math.floor((season?.endsAt.getTime() ?? 0) / 1000),
			level: p.level,
			number: 1,
			xp,
			xpForNextLevel: p.xpForNextLevel,
			xpIntoLevel: p.xpIntoLevel,
		});
		// Public: readable from another server too.
		const other = await simServer();
		const remote = await other.snapshot(A, { sections: ["season"] });
		expect(
			(remote.body?.sections as { season: { xp: number } } | undefined)?.season
				.xp
		).toBe(xp);
	});
});

/* ------------------------------- stat counters ------------------------------ */

describe("stat counters", () => {
	test("stats, hot values and lucky coins for rounds won; adSeconds is not a stat", async () => {
		const sim = await simServer();
		await joined(sim, A);
		sim.counter(A, "stat:kills", 3);
		sim.counter(A, "stat:deaths", 2);
		sim.counter(A, "stat:roundsWon", 1);
		sim.counter(A, "stat:adSeconds", 15);
		sim.counter(A, "stat:questsCompleted", 5);
		sim.flushCounters(A);
		const row = sim.outbox.at(-1);
		const { responses } = await sim.flush({ duplicate: true });
		const [first, second] = resultOf(sim, responses, row?.seq ?? 0);
		expect(first?.status).toBe("applied");
		expect(second?.status).toBe("duplicate");
		expect(
			(first?.result as { ignored: string[] } | undefined)?.ignored
		).toContain("stat:questsCompleted");
		const p = await profileOf(A);
		expect(p?.stats).toMatchObject({ deaths: 2, kills: 3, roundsWon: 1 });
		expect(p?.stats?.questsCompleted ?? 0).toBe(0);
		const local = localTime(new Date((row?.occurredAt ?? 0) * 1000), "SEA");
		expect(p?.luckycoins).toBe(luckyPerCoin(local));
		expect(responses[0]?.body?.hot[A]).toMatchObject({
			"stats.deaths": "2",
			"stats.kills": "3",
		});
		const state = await GamePlayerStateModel.findOne({ steamId: A }).lean<{
			accrual: { adsSeenAt?: number };
		}>();
		expect(state?.accrual.adsSeenAt).toBeGreaterThan(0);
	});
});

describe("stat counters (plausibility)", () => {
	test("rounds won are clamped to the window (they mint lucky coins)", async () => {
		const sim = await simServer();
		await joined(sim, A);
		sim.counter(A, "stat:roundsWon", 50);
		sim.flushCounters(A);
		const row = sim.outbox.at(-1);
		await sim.flush();
		const p = await profileOf(A);
		// 15 s window: 2 rounds of burst + 2 per minute.
		expect(p?.stats?.roundsWon).toBe(2);
		const local = localTime(new Date((row?.occurredAt ?? 0) * 1000), "SEA");
		expect(p?.luckycoins).toBe(2 * luckyPerCoin(local));
	});
});

/* -------------------------------- level-ups -------------------------------- */

describe("level-up rewards", () => {
	test("credits + chest once, with the economy.levelReward notice, under a lost response", async () => {
		await seedChests();
		const sim = await simServer();
		await joined(sim, A);
		sim.counter(A, "xp:missionCompleted", 2_000_000);
		sim.flushCounters(A);
		const first = await sim.flush({ dropResponse: true });
		const notices = first.responses[0]?.body?.notices ?? [];
		const reward = notices.find((n) => n.kind === "economy.levelReward");
		expect(notices.some((n) => n.kind === "economy.levelUp")).toBe(true);
		expect(reward).toBeDefined();
		const { cents, level } = (reward?.data ?? {}) as {
			cents: number;
			level: number;
		};
		expect(cents).toBeGreaterThanOrEqual(100);
		expect(cents).toBeLessThanOrEqual(5000);
		const replay = await sim.flush();
		expect(
			[...replay.results.values()].every((r) => r.status === "duplicate")
		).toBe(true);
		const p = await profileOf(A);
		expect(p?.credits).toBe(cents);
		expect(level).toBeGreaterThan(1);
		expect(await InventoryItemModel.countDocuments({ userId: p?.userId })).toBe(
			1
		);
	});
});

/* ------------------------------- playtime ------------------------------- */

describe("playtime-derived rewards (§6.1)", () => {
	test("team seconds become gems, lucky coins and Time Played XP, once", async () => {
		const sim = await simServer();
		const now = sim.now();
		sim.connect(A, "Player", now - 560);
		await sim.flush();
		sim.counter(A, "playtime:red", 540);
		sim.flushCounters(A, { from: now - 540, to: now });
		const row = sim.outbox.at(-1);
		const { responses } = await sim.flush({ concurrent: 3 });
		const statuses = resultOf(sim, responses, row?.seq ?? 0).map(
			(r) => r?.status
		);
		expect(statuses.filter((s) => s === "applied")).toHaveLength(1);
		await sim.drain();
		const at = new Date((row?.occurredAt ?? 0) * 1000);
		const server = await serverCtx(sim);
		clearBoostCache();
		const state = await serverBoostState(server, at);
		const local = localTime(at, server.region);
		const perDrop = gemsPerDrop({ local, name: "Player", plus: false, state });
		const pct = await bonusPct(sim, A, at);
		const p = await profileOf(A);
		expect(p?.gems).toBe(3 * perDrop);
		expect(p?.luckycoins).toBe(9 * luckyPerCoin(local));
		expect(p?.score).toBe(boosted(85, pct));
		const acc = (
			await GamePlayerStateModel.findOne({ steamId: A }).lean<{
				accrual: Record<string, number | string>;
			}>()
		)?.accrual;
		expect(acc).toMatchObject({
			econSeconds: 540,
			gemSec: 0,
			luckySec: 0,
			xpSec: 240,
		});
		expect(await ledger(A)).toBeGreaterThanOrEqual(1);
	});

	test("seconds beyond the session window are not credited", async () => {
		const sim = await simServer();
		const now = sim.now();
		sim.connect(A, "Player", now - 100);
		await sim.flush();
		sim.counter(A, "playtime:blu", 540);
		sim.flushCounters(A, { from: now - 540, to: now });
		await sim.flush();
		const acc = (
			await GamePlayerStateModel.findOne({ steamId: A }).lean<{
				accrual: Record<string, number>;
			}>()
		)?.accrual;
		// Session started 100 s ago (+10 s tick slack): at most 110 s count.
		expect(acc?.econSeconds).toBe(110);
	});

	test("at most 24 h of seconds per wall-clock day", async () => {
		const sim = await simServer();
		const now = sim.now();
		sim.connect(A, "Player", now - 560);
		await sim.flush();
		await GamePlayerStateModel.updateOne(
			{ steamId: A },
			{
				$set: {
					"accrual.econDay": utcDayKey(new Date()),
					"accrual.econSeconds": 86_400 - 100,
				},
			},
			{ upsert: true }
		);
		sim.counter(A, "playtime:red", 540);
		sim.flushCounters(A, { from: now - 540, to: now });
		await sim.flush();
		const acc = (
			await GamePlayerStateModel.findOne({ steamId: A }).lean<{
				accrual: Record<string, number>;
			}>()
		)?.accrual;
		expect(acc?.econSeconds).toBe(86_400);
		expect(acc?.luckySec).toBe(40); // 100 s → 1 coin + 40 s carried
	});
});
