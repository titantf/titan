// AFK XP rules (owner request seq 2079, `AFK_RULES` in @hype/game-contract):
// - a kill or assist on an AFK human gives 0 XP (`xp:<reason>:afkVictim`);
// - an AFK player keeps 20 % of award XP (`xp:<reason>:afk`) and of the
//   "Time Played" XP of the `playtime:afk` seconds (no gems, no lucky coins).
// The plugin only reports the idle detector's state; the server applies the
// shares. Pure rules first, then the counters through the batch endpoint.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import { GamePlayerStateModel, GameServerModel, ProfileModel } from "@hype/db";
import type { EventResult } from "@hype/game-contract";
import { AFK_RULES, xpKeepPct } from "@hype/game-contract";

import type { App } from "../../../app";
import type { GameServerDoc } from "../core/trust";
import { toServerCtx } from "../core/trust";
import { clearGameDb, setupGameTests } from "../testing/setup";
import type { SimServer } from "../testing/sim";
import { createSimServer } from "../testing/sim";
import {
	clearBoostCache,
	gemsPerDrop,
	luckyPerCoin,
	serverBoostState,
	TIME_RATES,
	xpBonusPct,
} from "./boosts";
import { localTime } from "./clock";
import { splitBudget } from "./playtime";
import { keptMilliXp } from "./progress";

const A = "76561198000004321";

/* ------------------------------- pure rules ------------------------------- */

describe("AFK rules (pure)", () => {
	test("the owner's numbers: AFK keeps 20 %, an AFK victim gives 0, AFK = 60 s idle", () => {
		expect(AFK_RULES).toEqual({
			idleSeconds: 60,
			keepPct: 20,
			victimKeepPct: 0,
		});
		expect(xpKeepPct(undefined)).toBe(100);
		expect(xpKeepPct("afk")).toBe(20);
		expect(xpKeepPct("afkVictim")).toBe(0);
	});

	test("kept milli-XP rounds down and is never negative", () => {
		expect(keptMilliXp(30_000, undefined)).toBe(30_000);
		expect(keptMilliXp(30_000, "afk")).toBe(6000);
		expect(keptMilliXp(325, "afk")).toBe(65);
		expect(keptMilliXp(1, "afk")).toBe(0);
		expect(keptMilliXp(30_000, "afkVictim")).toBe(0);
		expect(keptMilliXp(-5000, "afk")).toBe(0);
	});

	test("a seconds budget goes to active seconds first, then AFK seconds", () => {
		expect(splitBudget({ active: 100, afk: 50 }, 1000)).toEqual({
			active: 100,
			afk: 50,
		});
		expect(splitBudget({ active: 100, afk: 50 }, 120)).toEqual({
			active: 100,
			afk: 20,
		});
		expect(splitBudget({ active: 100, afk: 50 }, 60)).toEqual({
			active: 60,
			afk: 0,
		});
		expect(splitBudget({ active: 100, afk: 50 }, -5)).toEqual({
			active: 0,
			afk: 0,
		});
	});
});

/* ------------------------------ through the API ------------------------------ */

let app: App;

beforeAll(async () => {
	app = await setupGameTests([], { rewardPlugins: true });
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	clearBoostCache();
});

const profileOf = (steamId: string) => ProfileModel.findOne({ steamId }).lean();

async function accrualOf(steamId: string) {
	return (
		await GamePlayerStateModel.findOne({ steamId }).lean<{
			accrual: Record<string, number>;
		}>()
	)?.accrual;
}

async function serverCtx(sim: SimServer) {
	const doc = await GameServerModel.findById(sim.serverId).lean();
	return toServerCtx(doc as unknown as GameServerDoc);
}

/** XP bonus (×100) the server applies to `steamId` at `at` (no session time). */
async function bonusPct(sim: SimServer, steamId: string, at: Date) {
	clearBoostCache();
	const server = await serverCtx(sim);
	const state = await serverBoostState(server, at);
	clearBoostCache();
	const p = await profileOf(steamId);
	return xpBonusPct({
		local: localTime(at, server.region),
		name: p?.name ?? "",
		sessionSeconds: 0,
		state,
		userId: String(p?.userId),
	});
}

const boostedMilli = (milli: number, pct: number) =>
	Math.floor((milli * (100 + pct)) / 100 / 1000);

async function joined(sim: SimServer, steamId: string) {
	sim.connect(steamId);
	await sim.flush();
}

/** Flush the queued counters of `steamId`; the result of that event and its time. */
async function flushOne(sim: SimServer, steamId: string) {
	sim.flushCounters(steamId);
	const row = sim.outbox.at(-1);
	const { results } = await sim.flush();
	await sim.drain();
	return {
		at: new Date((row?.occurredAt ?? 0) * 1000),
		result: results.get(sim.eventId(row?.seq ?? 0)) as EventResult | undefined,
	};
}

describe("kills and assists on an AFK human", () => {
	test("give 0 XP but the event is applied (not an unknown key)", async () => {
		const sim = await createSimServer(app);
		await joined(sim, A);
		sim.counter(A, "xp:kill:afkVictim", 30_000);
		sim.counter(A, "xp:assist:afkVictim", 15_000);
		const { result } = await flushOne(sim, A);
		expect(result?.status).toBe("applied");
		expect(
			(result?.result as { ignored: string[] } | undefined)?.ignored ?? []
		).toEqual([]);
		expect((await profileOf(A))?.score ?? 0).toBe(0);
	});

	test("an AFK victim's kill does not pay out next to a normal kill", async () => {
		const sim = await createSimServer(app);
		await joined(sim, A);
		sim.counter(A, "xp:kill", 30_000);
		sim.counter(A, "xp:kill:afkVictim", 30_000 * 5);
		const { at } = await flushOne(sim, A);
		const pct = await bonusPct(sim, A, at);
		expect((await profileOf(A))?.score).toBe(boostedMilli(30_000, pct));
	});

	test("forged modifiers grant nothing: stacked, wrong case or unknown", async () => {
		const sim = await createSimServer(app);
		await joined(sim, A);
		sim.counter(A, "xp:kill:afkVictim:afk", 30_000);
		sim.counter(A, "xp:kill:afk:afkVictim", 30_000);
		sim.counter(A, "xp:kill:AFKVICTIM", 30_000);
		sim.counter(A, "xp:kill:victim", 30_000);
		const { result } = await flushOne(sim, A);
		expect(result?.status).toBe("applied");
		expect(
			(result?.result as { ignored: string[] } | undefined)?.ignored
		).toEqual(
			expect.arrayContaining([
				"xp:kill:AFKVICTIM",
				"xp:kill:afk:afkVictim",
				"xp:kill:afkVictim:afk",
				"xp:kill:victim",
			])
		);
		expect((await profileOf(A))?.score ?? 0).toBe(0);
	});
});

describe("XP of an AFK player", () => {
	test("awards keep 20 %; unknown reasons and modifiers are ignored", async () => {
		const sim = await createSimServer(app);
		await joined(sim, A);
		sim.counter(A, "xp:kill:afk", 30_000);
		sim.counter(A, "xp:nope", 5000);
		sim.counter(A, "xp:kill:bogus", 30_000);
		const { at, result } = await flushOne(sim, A);
		expect(result?.status).toBe("applied");
		expect(
			(result?.result as { ignored: string[] } | undefined)?.ignored
		).toEqual(expect.arrayContaining(["xp:nope", "xp:kill:bogus"]));
		const pct = await bonusPct(sim, A, at);
		expect((await profileOf(A))?.score).toBe(boostedMilli(6000, pct));
	});

	test("AFK seconds earn 20 % of Time Played XP and no gems or lucky coins", async () => {
		const sim = await createSimServer(app);
		const now = sim.now();
		sim.connect(A, "Player", now - 560);
		await sim.flush();
		// 600 s connected, 300 of them AFK: 300 active seconds and 300 AFK seconds.
		sim.counter(A, "playtime:red", 540);
		sim.counter(A, "playtime:afk", 300);
		sim.flushCounters(A, { from: now - 540, to: now });
		const row = sim.outbox.at(-1);
		await sim.flush();
		await sim.drain();
		const at = new Date((row?.occurredAt ?? 0) * 1000);
		const acc = await accrualOf(A);
		// Active 240 s: 1 gem drop (60 s carried), 4 coins, no time XP drop yet.
		// AFK 300 s: exactly one time XP drop at the AFK share.
		expect(acc).toMatchObject({
			afkXpSec: 0,
			econSeconds: 540,
			gemSec: 60,
			luckySec: 0,
			xpSec: 240,
		});
		const server = await serverCtx(sim);
		clearBoostCache();
		const state = await serverBoostState(server, at);
		const local = localTime(at, server.region);
		const p = await profileOf(A);
		expect(p?.gems).toBe(
			gemsPerDrop({ local, name: "Player", plus: false, state })
		);
		expect(p?.luckycoins).toBe(4 * luckyPerCoin(local));
		const afkDropMilli =
			(TIME_RATES.timeXpBase * 1000 * AFK_RULES.keepPct) / 100;
		expect(afkDropMilli).toBe(17_000);
		const pct = await bonusPct(sim, A, at);
		expect(p?.score).toBe(boostedMilli(afkDropMilli, pct));
	});

	test("a fully AFK player earns no gems or coins, and AFK time XP carries over", async () => {
		const sim = await createSimServer(app);
		const now = sim.now();
		sim.connect(A, "Player", now - 560);
		await sim.flush();
		sim.counter(A, "playtime:spectator", 200);
		sim.counter(A, "playtime:afk", 200);
		sim.flushCounters(A, { from: now - 540, to: now - 340 });
		await sim.flush();
		expect(await accrualOf(A)).toMatchObject({
			afkXpSec: 200,
			econSeconds: 200,
			gemSec: 0,
			luckySec: 0,
			xpSec: 0,
		});
		expect((await profileOf(A))?.score ?? 0).toBe(0);
		sim.counter(A, "playtime:spectator", 200);
		sim.counter(A, "playtime:afk", 200);
		sim.flushCounters(A, { from: now - 340, to: now - 140 });
		const row = sim.outbox.at(-1);
		await sim.flush();
		await sim.drain();
		expect(await accrualOf(A)).toMatchObject({
			afkXpSec: 100,
			econSeconds: 400,
		});
		const p = await profileOf(A);
		expect(p?.gems ?? 0).toBe(0);
		expect(p?.luckycoins ?? 0).toBe(0);
		const pct = await bonusPct(sim, A, new Date((row?.occurredAt ?? 0) * 1000));
		expect(p?.score).toBe(boostedMilli(17_000, pct));
	});

	test("forged AFK seconds above the team seconds earn nothing extra", async () => {
		const sim = await createSimServer(app);
		const now = sim.now();
		sim.connect(A, "Player", now - 560);
		await sim.flush();
		sim.counter(A, "playtime:red", 100);
		sim.counter(A, "playtime:afk", 50_000);
		sim.flushCounters(A, { from: now - 540, to: now });
		await sim.flush();
		// AFK seconds are a subset of the team seconds (players-chat clamps them).
		expect(await accrualOf(A)).toMatchObject({
			afkXpSec: 100,
			econSeconds: 100,
			xpSec: 0,
		});
		expect((await profileOf(A))?.score ?? 0).toBe(0);
	});

	test("dev servers grant no AFK time XP either", async () => {
		const sim = await createSimServer(app, { devSteamIds: [A], trust: "dev" });
		const now = sim.now();
		sim.connect(A, "Player", now - 560);
		await sim.flush();
		sim.counter(A, "playtime:red", 540);
		sim.counter(A, "playtime:afk", 540);
		sim.flushCounters(A, { from: now - 540, to: now });
		await sim.flush();
		expect((await profileOf(A))?.score ?? 0).toBe(0);
	});
});
