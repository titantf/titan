// `playtime:*` counters: ServerPlaytime, daily buckets, weekly hours (hot),
// cross-key and daily caps, weekly rewards granted exactly once under
// duplicated, concurrent and lost-response delivery, listeners.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import {
	GameEventModel,
	GamePlaytimeDayModel,
	InventoryItemModel,
	ProfileModel,
	ServerPlaytimeModel,
	StoreItemModel,
} from "@hype/db";

import type { App } from "../../../app";
import type { SimServer } from "../testing/sim";
import { createSimServer } from "../testing/sim";
import type { PlaytimeSeconds } from "./index";
import { onPlaytime } from "./index";
import {
	A,
	allResultsOf,
	resetPlayersChat,
	resultOf,
	sectionOf,
	setupPlayersChat,
} from "./testing";
import { DAY_MS, daysBefore, utcDay } from "./util";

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
	test("crossing 10 h grants the Epic Chest once, even with duplicated + lost responses", async () => {
		const sim = await connected();
		await seedPastWeek(10 * 3600 - 5);
		sim.counter(A, "playtime:red", 10);
		sim.flushCounters(A);
		const lost = await sim.flush({ dropResponse: true });
		expect(lost.responses[0]?.status).toBe(200);
		const again = await sim.flush({ duplicate: true });
		const statuses = again.responses.flatMap((r) => r.body?.results ?? []);
		expect(statuses.every((r) => r.status === "duplicate")).toBe(true);
		expect(await chestCount()).toBe(1);
		const p = await ProfileModel.findOne({ steamId: A }).lean();
		expect(p?.weekly?.h5).toBe(1);
		expect(p?.weekly?.h15 ?? 0).toBe(0);

		// Later flushes this week do not grant the tier again.
		sim.counter(A, "playtime:red", 10);
		sim.flushCounters(A);
		await sim.flush();
		expect(await chestCount()).toBe(1);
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
		// 10 h: 1 chest, 25 h: 1 chest, 50 h: 1 chest + 3 fragments.
		expect(await chestCount()).toBe(6);
		const notices = flush.responses.flatMap((r) => r.body?.notices ?? []);
		expect(
			notices.filter((n) => n.kind === "players.weeklyReward").length
		).toBeGreaterThanOrEqual(3);
		const p = await ProfileModel.findOne({ steamId: A }).lean();
		expect(p?.weekly).toMatchObject({ h15: 1, h30: 1, h5: 1 });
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
		expect(await chestCount()).toBe(1);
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
