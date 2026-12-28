// `playtime:*` counters: ServerPlaytime, daily buckets, weekly hours (hot),
// cross-key and daily caps, weekly rewards granted exactly once under
// duplicated, concurrent and lost-response delivery, listeners.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import {
	GameEventModel,
	GamePlaytimeDayModel,
	InventoryItemModel,
	NotificationModel,
	ProfileModel,
	ServerPlaytimeModel,
	StoreItemModel,
} from "@hype/db";
import { WEEKLY_REWARD_TIERS } from "@hype/game-contract";

import type { App } from "../../../app";
import { createSimServer, type SimServer } from "../testing/sim";
import { onPlaytime, type PlaytimeSeconds } from "./index";
import {
	A,
	allResultsOf,
	resetPlayersChat,
	resultOf,
	sectionOf,
	setupPlayersChat,
} from "./testing";
import { DAY_MS, daysBefore, utcDay } from "./util";
import {
	claimWeeklyOnSite,
	notifyClaimableTiers,
	weekStamp,
} from "./weekly-claim";

let app: App;
const seen: PlaytimeSeconds[] = [];

beforeAll(async () => {
	app = await setupPlayersChat();
	onPlaytime((_ctx, input) => {
		seen.push({ afk: input.afk, team: { ...input.team }, total: input.total });
		return Promise.resolve();
	});
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
	seen.length = 0;
	await StoreItemModel.create([
		{ legacyId: 2517, name: "Epic Chest", quality: "Epic" },
		{ legacyId: 2518, name: "Legendary Chest", quality: "Legendary" },
		{ legacyId: 3473, name: "Supply Drop Fragments", quality: "Legendary" },
	]);
});

let sessionStart = 0;

async function connected(): Promise<SimServer> {
	const sim = await createSimServer(app);
	// Counter allowances are cumulative per session (§9.3): start it 15 s ago.
	sessionStart = sim.now() - 15;
	sim.connect(A, undefined, sessionStart);
	await sim.flush();
	return sim;
}

/** Seed `seconds` of playtime on earlier days of this week (not today). */
async function seedPastWeek(seconds: number) {
	const now = new Date();
	await GamePlaytimeDayModel.create({
		day: daysBefore(now, 1),
		expiresAt: new Date(now.getTime() + 30 * DAY_MS),
		red: seconds,
		steamId: A,
		total: seconds,
	});
}

const chestCount = async () =>
	InventoryItemModel.countDocuments({ steamId: A });

/** Item units the first `tiers` weekly tiers grant (one inventory row each). */
function unitsOf(tiers: number): number {
	let units = 0;
	for (const tier of WEEKLY_REWARD_TIERS.slice(0, tiers)) {
		for (const item of tier.items) {
			units += item.qty;
		}
	}
	return units;
}

describe("playtime counters", () => {
	test("updates ServerPlaytime, the day bucket and the weekly-hours hot value", async () => {
		const sim = await connected();
		sim.counter(A, "playtime:red", 10);
		sim.counter(A, "playtime:afk", 4);
		sim.flushCounters(A);
		const flush = await sim.flush();
		const row = sim.outbox.length === 0 ? null : sim.outbox[0];
		expect(row).toBeNull();
		const res = flush.responses[0]?.body;
		expect(res?.results.at(-1)).toMatchObject({
			result: { clamped: [], ignored: [] },
			status: "applied",
		});
		expect(res?.hot[A]?.["social.weeklyHours"]).toBe("0");
		const sp = await ServerPlaytimeModel.findOne({ steamId: A }).lean();
		expect(sp).toMatchObject({ blu: 0, red: 10, spectator: 0, total: 10 });
		const day = await GamePlaytimeDayModel.findOne({
			day: utcDay(new Date()),
			steamId: A,
		}).lean();
		expect(day).toMatchObject({ afk: 4, red: 10, total: 10 });
		expect(seen).toEqual([
			{ afk: 4, team: { blu: 0, red: 10, spectator: 0 }, total: 10 },
		]);
	});

	test("unknown playtime keys are ignored", async () => {
		const sim = await connected();
		sim.counter(A, "playtime:purple", 5);
		sim.counter(A, "playtime:red:x", 5);
		sim.flushCounters(A);
		const flush = await sim.flush();
		expect(flush.responses[0]?.body?.results.at(-1)?.result).toEqual({
			clamped: [],
			ignored: ["playtime:purple", "playtime:red:x"],
		});
		expect(await ServerPlaytimeModel.countDocuments({})).toBe(0);
	});

	test("team seconds of one flush never exceed the window (+30 s burst)", async () => {
		const sim = await connected();
		sim.counter(A, "playtime:red", 40);
		sim.counter(A, "playtime:blu", 40);
		sim.counter(A, "playtime:afk", 200);
		// 15 s of session
		sim.flushCounters(A, { from: sessionStart, to: sessionStart + 15 });
		const flush = await sim.flush();
		const ev = flush.responses[0]?.body?.results.at(-1);
		expect(ev?.status).toBe("applied");
		const sp = await ServerPlaytimeModel.findOne({ steamId: A }).lean();
		expect(sp?.total).toBe(45);
		expect(sp?.red).toBe(40);
		expect(sp?.blu).toBe(5);
		const day = await GamePlaytimeDayModel.findOne({ steamId: A }).lean();
		expect(day?.afk).toBe(45);
		const stored = await GameEventModel.findOne({
			type: "counters.delta",
		}).lean();
		expect(stored?.clamped).toBe(true);
	});

	test("at most 24 h count per wall-clock day across servers", async () => {
		const sim = await connected();
		const now = new Date();
		await GamePlaytimeDayModel.create({
			day: utcDay(now),
			expiresAt: new Date(now.getTime() + DAY_MS),
			red: 86_390,
			steamId: A,
			total: 86_390,
		});
		sim.counter(A, "playtime:red", 15);
		sim.flushCounters(A);
		await sim.flush();
		const day = await GamePlaytimeDayModel.findOne({
			day: utcDay(now),
			steamId: A,
		}).lean();
		expect(day?.total).toBe(86_400);
	});
});

describe("weekly rewards", () => {
	test("crossing 10 h grants the 10 h tier once, even with duplicated + lost responses", async () => {
		const sim = await connected();
		await seedPastWeek(10 * 3600 - 5);
		sim.counter(A, "playtime:red", 10);
		sim.flushCounters(A);
		const lost = await sim.flush({ dropResponse: true });
		expect(lost.responses[0]?.status).toBe(200);
		const again = await sim.flush({ duplicate: true });
		const statuses = again.responses.flatMap((r) => r.body?.results ?? []);
		expect(statuses.every((r) => r.status === "duplicate")).toBe(true);
		expect(await chestCount()).toBe(unitsOf(1));
		const p = await ProfileModel.findOne({ steamId: A }).lean();
		expect(p?.weekly?.h5).toBe(weekStamp(new Date()));
		expect(p?.weekly?.h15 ?? 0).toBe(0);

		// Later flushes this week do not grant the tier again.
		sim.counter(A, "playtime:red", 10);
		sim.flushCounters(A);
		await sim.flush();
		expect(await chestCount()).toBe(unitsOf(1));
	});

	test("concurrent delivery of the threshold flush grants every crossed tier exactly once", async () => {
		const sim = await connected();
		await seedPastWeek(50 * 3600 - 5);
		sim.counter(A, "playtime:blu", 10);
		sim.flushCounters(A);
		const row = sim.outbox.at(-1);
		const flush = await sim.flush({ concurrent: 4 });
		if (!row) {
			throw new Error("missing row");
		}
		const results = allResultsOf(sim, flush, row);
		expect(results.filter((r) => r.status === "applied")).toHaveLength(1);
		// 10 h: 2 items, 25 h: 3 items, 50 h: 7 items (WEEKLY_REWARD_TIERS).
		expect(await chestCount()).toBe(unitsOf(3));
		expect(unitsOf(3)).toBe(12);
		const notices = flush.responses.flatMap((r) => r.body?.notices ?? []);
		const weekly = notices.filter((n) => n.kind === "players.weeklyReward");
		expect(weekly.length).toBeGreaterThanOrEqual(3);
		// The plugin announces the notice items (#1105), so they match the tier.
		const top = weekly.find((n) => (n.data as { hours?: number }).hours === 50);
		expect((top?.data as { items?: unknown } | undefined)?.items).toEqual(
			WEEKLY_REWARD_TIERS[2].items.map(({ name, quality, qty }) => ({
				name,
				quality,
				qty,
			}))
		);
		const p = await ProfileModel.findOne({ steamId: A }).lean();
		const week = weekStamp(new Date());
		expect(p?.weekly).toMatchObject({ h15: week, h30: week, h5: week });
		const snap = await sim.snapshot(A, { sections: ["social"] });
		const social = sectionOf(snap, "social");
		expect(social.weeklyRewards).toEqual({ h10: true, h25: true, h50: true });
		expect(social.weeklyHours).toBe(50);
	});

	test("a reset week (job sets flags to 0) can be claimed again", async () => {
		const sim = await connected();
		await seedPastWeek(10 * 3600);
		await ProfileModel.updateOne({ steamId: A }, { $set: { "weekly.h5": 1 } });
		sim.counter(A, "playtime:red", 5);
		sim.flushCounters(A);
		await sim.flush();
		expect(await chestCount()).toBe(0);
		await ProfileModel.updateOne({ steamId: A }, { $set: { "weekly.h5": 0 } });
		sim.counter(A, "playtime:red", 5);
		sim.flushCounters(A);
		const flush = await sim.flush();
		expect(flush.responses[0]?.body?.results.at(-1)?.status).toBe("applied");
		expect(await chestCount()).toBe(unitsOf(1));
	});
});

describe("weekly rewards on titan.tf (#1206)", () => {
	const userIdOf = async () =>
		String((await ProfileModel.findOne({ steamId: A }).lean())?.userId);
	const codeOf = async (p: Promise<unknown>) =>
		await p.then(
			() => "ok",
			(e: { code?: string }) => e.code
		);

	/** A player whose in-game hours reach the 10 h tier after the Monday reset. */
	async function reachedAfterReset(): Promise<SimServer> {
		const sim = await connected();
		await seedPastWeek(10 * 3600);
		await ProfileModel.updateOne({ steamId: A }, { $set: { "weekly.h5": 1 } });
		sim.counter(A, "playtime:red", 5);
		sim.flushCounters(A);
		await sim.flush();
		await ProfileModel.updateOne({ steamId: A }, { $set: { "weekly.h5": 0 } });
		return sim;
	}

	test("a reached tier is claimed on the site once, and the game never grants it again", async () => {
		const sim = await reachedAfterReset();
		expect(await chestCount()).toBe(0);
		const userId = await userIdOf();
		const tier = await claimWeeklyOnSite(userId, "h10");
		expect(tier.hours).toBe(10);
		expect(await chestCount()).toBe(unitsOf(1));
		expect(await codeOf(claimWeeklyOnSite(userId, "h10"))).toBe(
			"ALREADY_CLAIMED"
		);
		sim.counter(A, "playtime:red", 5);
		sim.flushCounters(A);
		await sim.flush();
		expect(await chestCount()).toBe(unitsOf(1));
	});

	test("last week's stamp does not block this week, and last week cannot claim after it", async () => {
		await connected();
		await seedPastWeek(10 * 3600);
		const now = new Date();
		const week = weekStamp(now);
		// Saved after the Monday reset by an event received on Sunday.
		await ProfileModel.updateOne(
			{ steamId: A },
			{ $set: { "weekly.h5": week - 7 } }
		);
		const userId = await userIdOf();
		await claimWeeklyOnSite(userId, "h10", now);
		expect(await chestCount()).toBe(unitsOf(1));
		const p = await ProfileModel.findOne({ steamId: A }).lean();
		expect(p?.weekly?.h5).toBe(week);
		const lastWeek = new Date(now.getTime() - 7 * DAY_MS);
		expect(await codeOf(claimWeeklyOnSite(userId, "h10", lastWeek))).toBe(
			"ALREADY_CLAIMED"
		);
		expect(await chestCount()).toBe(unitsOf(1));
	});

	test("last week's stamp shows as open and does not block the reward in game", async () => {
		const sim = await connected();
		await seedPastWeek(10 * 3600);
		const week = weekStamp(new Date());
		await ProfileModel.updateOne(
			{ steamId: A },
			{ $set: { "weekly.h5": week - 7 } }
		);
		expect(await notifyClaimableTiers()).toBe(1);
		const snap = await sim.snapshot(A, { sections: ["social"] });
		expect(sectionOf(snap, "social").weeklyRewards).toEqual({
			h10: false,
			h25: false,
			h50: false,
		});
		for (const _flush of [1, 2]) {
			sim.counter(A, "playtime:red", 5);
			sim.flushCounters(A);
			// biome-ignore lint/performance/noAwaitInLoops: the second flush comes after the first
			await sim.flush();
			expect(await chestCount()).toBe(unitsOf(1));
		}
		const p = await ProfileModel.findOne({ steamId: A }).lean();
		expect(p?.weekly?.h5).toBe(week);
	});

	test("the site refuses a tier the in-game hours do not reach", async () => {
		await connected();
		await seedPastWeek(9 * 3600);
		const userId = await userIdOf();
		expect(await codeOf(claimWeeklyOnSite(userId, "h10"))).toBe("NOT_EARNED");
		expect(await chestCount()).toBe(0);
	});

	test("a tier crossed live in game also notifies the site and launcher", async () => {
		const sim = await connected();
		await seedPastWeek(10 * 3600 - 5);
		sim.counter(A, "playtime:red", 10);
		sim.flushCounters(A);
		await sim.flush();
		expect(
			await NotificationModel.countDocuments({
				type: "progression.weeklyReward",
			})
		).toBe(1);
	});

	test("after the reset, players who reach a tier are told once to claim it", async () => {
		await reachedAfterReset();
		expect(await notifyClaimableTiers()).toBe(1);
		expect(await notifyClaimableTiers()).toBe(0);
		const n = await NotificationModel.findOne({
			type: "progression.weeklyReady",
		}).lean();
		expect((n?.payload as { href?: string } | undefined)?.href).toBe(
			"/dailies"
		);
	});
});

describe("counter flush result of a single event", () => {
	test("resultOf helper sees the counters.delta result", async () => {
		const sim = await connected();
		sim.counter(A, "playtime:spectator", 3);
		sim.flushCounters(A);
		const row = sim.outbox.at(-1);
		const flush = await sim.flush();
		if (!row) {
			throw new Error("missing row");
		}
		expect(resultOf(sim, flush, row).status).toBe("applied");
		expect(
			(await ServerPlaytimeModel.findOne({ steamId: A }).lean())?.spectator
		).toBe(3);
	});
});
