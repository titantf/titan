// Regression tests of the Game API v1 review fixes: counter windows, presence
// forgery and supersession, corroboration of outage backlogs and concurrent
// starts, referenced presence on replay, install sprawl, seq rewind, clock
// skew of immediate events, idempotency TTL, server-scoped chains, budgets,
// the removed v1 aliases and the Bearer pre-check.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import {
	GameEventModel,
	GameInstallModel,
	GamePresenceModel,
	GameServerModel,
	mongoose,
	ProfileModel,
} from "@hype/db";
import { BUDGET_DAILY_HOURS, DEFAULT_BUDGETS } from "@hype/game-contract";

import type { App } from "../../../app";
import { raiseServerStatSample } from "../../stats/server-stat";
import { economyXpBoost, superchargePct } from "../economy/boosts";
import { questReward } from "../quests-law/quests";
import { registerTestEvents } from "../testing/fixtures";
import { clearGameDb, setupGameTests } from "../testing/setup";
import type { SimServer } from "../testing/sim";
import { createSimServer } from "../testing/sim";
import { BudgetExceeded, budgetMeter } from "./budgets";
import { boundWindow } from "./counters";
import { MAX_ACTIVE_INSTALLS } from "./install";
import type { EventCtx } from "./registry";
import { toServerCtx } from "./trust";

const A = "76561198000004321";
const B = "76561198000000001";
const C = "76561198000000002";
const D = "76561198000000003";

let app: App;

beforeAll(async () => {
	app = await setupGameTests();
	registerTestEvents();
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

async function kills(steamId: string): Promise<number> {
	const p = await ProfileModel.findOne({ steamId }).lean<{
		stats?: { kills?: number };
	}>();
	return p?.stats?.kills ?? 0;
}

function resultOf(
	flush: Awaited<ReturnType<SimServer["flush"]>>,
	sim: SimServer,
	seq: number
) {
	return flush.results.get(sim.eventId(seq));
}

describe("counter windows (abuse-counter-window-unbounded)", () => {
	test("boundWindow clamps to the session start, the cursor and the event time", () => {
		expect(
			boundWindow({
				creditedTo: null,
				from: 0,
				occurredAt: 1000,
				startedAt: 990,
				to: 5000,
			})
		).toEqual({ creditedTo: 1000, from: 985, sessionSeconds: 10, to: 1000 });
		// An overlapping window starts at the cursor.
		expect(
			boundWindow({
				creditedTo: 1000,
				from: 900,
				occurredAt: 1010,
				startedAt: 990,
				to: 1010,
			}).from
		).toBe(1000);
	});

	test("from = 0 never unlocks more than the session allows", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		sim.counter(A, "stat:kills", 200_000);
		const now = sim.now();
		sim.flushCounters(A, { from: 0, to: now });
		await sim.flush();
		// stat cap: 120/min + 240 burst over a session a few seconds old.
		expect(await kills(A)).toBeLessThanOrEqual(260);
		expect(await kills(A)).toBeGreaterThan(0);
	});

	test("N overlapping events share one allowance (one burst per session)", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		const now = sim.now();
		for (let i = 0; i < 20; i += 1) {
			sim.counter(A, "stat:kills", 240);
			sim.flushCounters(A, { from: now - 15, to: now });
		}
		await sim.flush();
		expect(await kills(A)).toBeLessThanOrEqual(260);
		const presence = await GamePresenceModel.findOne({ steamId: A }).lean();
		expect(presence?.creditedTo).toBeGreaterThan(0);
	});
});

describe("presence forgery and supersession", () => {
	test("a community server can not take over a player live on an official server", async () => {
		const official = await createSimServer(app);
		official.connect(A);
		await official.flush();
		const community = await createSimServer(app, { trust: "community" });
		await community.heartbeat(30);
		const start = community.connect(A);
		const res = await community.flush();
		const r = res.results.get(start);
		expect(r).toMatchObject({ code: "PRESENCE_CONFLICT", status: "retry" });
		const live = await GamePresenceModel.findOne({
			installId: official.installId,
		}).lean();
		expect(live?.endedAt).toBeNull();
		// The official server's player keeps working.
		const grant = official.emit("debug.testGrant", A, { cents: 5 });
		const after = await official.flush();
		expect(resultOf(after, official, grant.seq)?.status).toBe("applied");
		// And the community server never sees private sections.
		const snap = await community.snapshot(A);
		const sections = snap.body?.sections as Record<string, unknown>;
		expect(sections.wallet).toBeUndefined();
		expect(sections.inventory).toBeUndefined();
		expect(
			(await community.request("GET", `/players/${A}/networth`)).status
		).toBe(403);
	});

	test("a replayed older session.start never closes the player's newer session", async () => {
		const a = await createSimServer(app);
		const b = await createSimServer(app);
		const t = a.now();
		b.connect(A, "Alice", t);
		await b.flush();
		// Server A was in an outage: its start is 5 min older.
		const old = a.connect(A, "Alice", t - 300);
		const replay = await a.flush();
		expect(replay.results.get(old)?.status).toBe("applied");
		const onB = await GamePresenceModel.findOne({
			installId: b.installId,
		}).lean();
		expect(onB?.endedAt).toBeNull();
		const onA = await GamePresenceModel.findOne({
			installId: a.installId,
		}).lean();
		expect(onA?.endedBy).toBe("superseded");
		expect(onA?.endedAt?.getTime()).toBe(t * 1000);
		const profile = await ProfileModel.findOne({ steamId: A }).lean();
		expect(profile?.serverIp).not.toBe("");
	});
});

describe("corroboration (exactly-once-corroboration-*)", () => {
	test("concurrent session.starts can not overshoot the cap", async () => {
		const sim = await createSimServer(app);
		const starts = [A, B, C, D].map((id) => sim.connect(id));
		const res = await sim.flush();
		const applied = starts.filter(
			(id) => res.results.get(id)?.status === "applied"
		);
		// No heartbeat: at most 0 + 2 (slack) sessions.
		expect(applied).toHaveLength(2);
	});

	test("an outage backlog is judged by the reported count of its own time", async () => {
		const sim = await createSimServer(app);
		const t = sim.now();
		// The snapshot of that time was replayed (server_stat sample, not live).
		await raiseServerStatSample(
			new mongoose.Types.ObjectId(sim.serverId),
			{ bots: 0, hostname: "Backlog", map: "pl_upward", players: 6 },
			new Date((t - 400) * 1000)
		);
		const players = Array.from(
			{ length: 6 },
			(_, i) => `765611980000001${String(10 + i)}`
		);
		const starts = players.map((id) => sim.connect(id, "P", t - 400));
		const res = await sim.flush();
		for (const id of starts) {
			expect(res.results.get(id)?.status).toBe("applied");
		}
	});
});

describe("referenced presence on replay", () => {
	test("a replayed event names a player whose session the sweep closed during the outage", async () => {
		const sim = await createSimServer(app);
		const t = sim.now();
		sim.connect(A, "A", t - 500);
		sim.connect(B, "B", t - 500);
		await sim.flush();
		// Sweep closed B at its last sign of life (before the outage).
		await GamePresenceModel.updateOne(
			{ steamId: B },
			{
				$set: {
					endedAt: new Date((t - 450) * 1000),
					endedBy: "sweep",
				},
			}
		);
		const row = sim.emit(
			"debug.testTarget",
			A,
			{ target: B },
			{ occurredAt: t - 200 }
		);
		const res = await sim.flush();
		expect(resultOf(res, sim, row.seq)?.status).toBe("applied");
	});

	test("a live event naming an absent player is rejected at once", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		const row = sim.emit("debug.testTarget", A, { target: C });
		const res = await sim.flush();
		expect(resultOf(res, sim, row.seq)).toMatchObject({
			code: "NOT_PRESENT",
			status: "rejected",
		});
	});
});

describe("installs, seq floor, clock and TTL", () => {
	test("a token can not mint unlimited installs", async () => {
		const sim = await createSimServer(app);
		for (let i = 0; i < MAX_ACTIVE_INSTALLS; i += 1) {
			const clone = sim.cloneInstall();
			clone.state.installId = crypto.randomUUID();
			clone.emit("debug.echo", null, { data: "x" });
			// biome-ignore lint/performance/noAwaitInLoops: installs are created in order
			const r = await clone.flush();
			expect(r.responses[0]?.status).toBe(200);
		}
		const extra = sim.cloneInstall();
		extra.state.installId = crypto.randomUUID();
		extra.emit("debug.echo", null, { data: "x" });
		const refused = await extra.flush();
		expect(refused.responses[0]?.status).toBe(409);
		expect(await GameInstallModel.countDocuments()).toBe(MAX_ACTIVE_INSTALLS);
	});

	test("batch and ping carry the seq floor; a rewound seq from a newer boot is SEQ_REWIND", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		const grant = sim.emit("debug.testGrant", A, { cents: 1 });
		const first = await sim.flush();
		expect(first.responses[0]?.body?.seqFloor).toBe(grant.seq);
		const ping = (await (
			await sim.request("GET", `/ping?installId=${sim.installId}`)
		).json()) as { seqFloor?: number };
		expect(ping.seqFloor).toBe(grant.seq);
		// Snapshot restore: a new boot reuses the seq with another payload.
		sim.reboot();
		sim.state.nextSeq = grant.seq;
		sim.state.chain.delete(A);
		const reused = sim.emit("debug.testGrant", A, { cents: 2 });
		const second = await sim.flush();
		expect(resultOf(second, sim, reused.seq)).toMatchObject({
			code: "SEQ_REWIND",
			status: "rejected",
		});
	});

	test("an immediate event stamped beyond the future skew expires (never applies later)", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		const row = sim.emit(
			"debug.testImmediate",
			A,
			{ cents: 5 },
			{ immediate: true, occurredAt: sim.now() + 3600 }
		);
		const res = await sim.flush();
		expect(resultOf(res, sim, row.seq)).toMatchObject({
			code: "CLOCK_SKEW",
			status: "expired",
		});
	});

	test("idempotency rows outlive the accept window, anchored on the later of received/occurred", async () => {
		const sim = await createSimServer(app);
		const row = sim.emit(
			"debug.echo",
			null,
			{ data: "x" },
			{ occurredAt: sim.now() + 100 }
		);
		await sim.flush();
		const stored = await GameEventModel.findOne({ seq: row.seq }).lean();
		expect(stored?.expiresAt.getTime()).toBeGreaterThanOrEqual(
			(row.occurredAt + 15 * 86_400) * 1000
		);
	});

	test("a retrying server-scoped chain does not block another one", async () => {
		const sim = await createSimServer(app);
		// A heartbeat chained on a predecessor that never arrives (GAP retry)…
		sim.skipSeq(null);
		const lost = sim.state.nextSeq - 1;
		sim.state.chain.set("#server.heartbeat", lost);
		const hb = sim.emit("server.heartbeat", null, { map: "pl_upward" });
		// …and an unrelated server-scoped event in the same batch is processed.
		const ack = sim.emit("server.rcon.ack", null, {
			commandId: "0123456789abcdef01234567",
			response: "ok",
		});
		const res = await sim.flush();
		expect(resultOf(res, sim, hb.seq)).toMatchObject({
			code: "GAP",
			status: "retry",
		});
		expect(resultOf(res, sim, ack.seq)).toMatchObject({
			code: "NOT_FOUND",
			status: "rejected",
		});
	});
});

describe("budgets (abuse-budgets-incomplete)", () => {
	test("lucky coins, tokens and XP are metered; the daily budget binds", () => {
		const server = toServerCtx({
			_id: undefined as never,
			address: "x",
			trust: "community",
		});
		const meter = budgetMeter(server, {});
		expect(() =>
			meter.add("luckycoinsOut", DEFAULT_BUDGETS.community.luckycoinsOut + 1)
		).toThrow(BudgetExceeded);
		expect(() => meter.add("tokensOut", 1)).toThrow(BudgetExceeded);
		const daily = budgetMeter(server, {
			daily: {
				xpOut: DEFAULT_BUDGETS.community.xpOut * BUDGET_DAILY_HOURS,
			},
		});
		expect(() => daily.add("xpOut", 1)).toThrow(BudgetExceeded);
	});
});

describe("routes", () => {
	test("v1 has no /connect, /disconnect, /playtime; the legacy alias is official-only", async () => {
		const community = await createSimServer(app, { trust: "community" });
		const body = { blu: 86_400, red: 86_400, spectator: 86_400, steamId: A };
		expect((await community.request("POST", "/playtime", body)).status).toBe(
			404
		);
		const legacy = await app.request("/api/servers/game/playtime", {
			body: JSON.stringify(body),
			headers: {
				authorization: `Bearer ${community.token}`,
				"content-type": "application/json",
			},
			method: "POST",
		});
		expect(legacy.status).toBe(403);
	});

	test("a malformed Bearer header is refused before the body is read", async () => {
		const res = await app.request("/api/game/v1/events:batch", {
			body: "x".repeat(1000),
			headers: { authorization: "Bearer nope" },
			method: "POST",
		});
		expect(res.status).toBe(401);
	});
});

describe("parity", () => {
	test("supercharge applies to a winner of a server-scoped reward (their own session)", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		const profile = await ProfileModel.findOne({ steamId: A }).lean();
		const doc = await GameServerModel.findById(sim.serverId).lean();
		const now = new Date();
		const ctx = {
			install: { firstSeenAt: now, installId: sim.installId },
			occurredAt: now,
			profile: null,
			server: toServerCtx(doc as never),
			session: undefined,
			sessionId: null,
			userId: null,
		} as unknown as EventCtx;
		const boost = () =>
			economyXpBoost({
				baseMilliXp: 3_500_000,
				ctx,
				reason: "teamContract",
				userId: profile?.userId as never,
			});
		const fresh = await boost();
		await GamePresenceModel.updateOne(
			{ steamId: A },
			{ $set: { startedAt: new Date(now.getTime() - 7 * 3_600_000) } }
		);
		const long = await boost();
		expect(Math.round((long - fresh) * 100)).toBe(superchargePct(7 * 3600));
		expect(superchargePct(7 * 3600)).toBeGreaterThan(0);
	});

	test("quest completion tiers follow legacy T_CompleteQuest", () => {
		const closed = { campaign: null, level: 0, xp: 0 };
		const q = (reward: number) => ({ reward }) as never;
		expect(questReward(q(5), closed)).toMatchObject({ gems: 100, xp: 2000 });
		for (const reward of [0, 7, 10, 15]) {
			expect(questReward(q(reward), closed)).toMatchObject({
				gems: 200,
				xp: 4000,
			});
		}
		// Battle pass open: a reward-0 quest pays nothing (legacy reward > 0 guard).
		const open = {
			campaign: { maxLevel: 100 },
			level: 1,
			xp: 0,
		} as never;
		expect(questReward(q(0), open)).toMatchObject({ battlepassXp: 0, xp: 0 });
		expect(questReward(q(10), open)).toMatchObject({
			battlepassXp: 10,
			xp: 250,
		});
	});
});
