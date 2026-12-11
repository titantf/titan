// Foundation tests (ARCHITECTURE.md §14.1 items 7, 9–15, 17, 18): presence,
// clock, deadlines, trust and budgets, install identity and token rotation.
// Snapshots, revs and hot values, MOTD SSO, settings LWW and the v1 aliases
// are in protocol-snapshot.test.ts; shared pieces in protocol.fixtures.ts.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import {
	GameEventModel,
	GameInstallModel,
	GamePresenceModel,
	GameServerModel,
	ProfileModel,
	ServerConnectModel,
	UserModel,
} from "@hype/db";

import type { App } from "../../../app";
import { rotateServerToken } from "../../servers/game";
import { registerTestEvents } from "../testing/fixtures";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, SimServer } from "../testing/sim";
import { rebindInstall } from "./install";
import { sweepPresence } from "./presence";
import { A, B, C, credits } from "./protocol.fixtures";

let app: App;

beforeAll(async () => {
	app = await setupGameTests();
	registerTestEvents();
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

describe("presence", () => {
	test("session.start creates User + Profile + presence + ServerConnect; map change keeps the session", async () => {
		const sim = await createSimServer(app);
		const sessionId = sim.connect(A, "Alice");
		const { results } = await sim.flush();
		const start = results.get(sessionId);
		expect(start?.status).toBe("applied");
		const user = await UserModel.findOne({ steamId: A }).lean();
		expect(user?.email).toBe(`${A}@steam.invalid`);
		expect(start?.result).toEqual({ userId: String(user?._id) });
		expect(
			await ProfileModel.exists({ steamId: A, userId: user?._id })
		).not.toBeNull();
		sim.mapChange("cp_badlands");
		sim.emit("debug.testGrant", A, { cents: 1 });
		await sim.flush();
		expect(await ServerConnectModel.countDocuments({ steamId: A })).toBe(1);
		expect(await GamePresenceModel.countDocuments({ steamId: A })).toBe(1);
		sim.disconnect(A);
		await sim.flush();
		const p = await GamePresenceModel.findOne({ sessionId }).lean();
		expect(p?.endedBy).toBe("event");
	});

	test("a player moving to another server: the old server's later events are NOT_PRESENT, wallet consistent", async () => {
		const s1 = await createSimServer(app);
		const s2 = await createSimServer(app);
		s1.connect(A);
		await s1.flush();
		s2.connect(A);
		await s2.flush();
		const old = await GamePresenceModel.findOne({
			installId: s1.installId,
		}).lean();
		expect(old?.endedBy).toBe("superseded");
		const late = s1.emit(
			"debug.testGrant",
			A,
			{ cents: 50 },
			{
				// Beyond the 30 s grace a superseded session gets (clock skew).
				occurredAt: s1.now() + 60,
			}
		);
		const fresh = s2.emit("debug.testGrant", A, { cents: 7 });
		const r1 = await s1.flush();
		const r2 = await s2.flush();
		expect(r1.results.get(s1.eventId(late.seq))).toMatchObject({
			code: "NOT_PRESENT",
			status: "rejected",
		});
		expect(r2.results.get(s2.eventId(fresh.seq))?.status).toBe("applied");
		expect(await credits(A)).toBe(7);
	});

	test("a player moving to another server: the old server's backlog from before the move still applies", async () => {
		const s1 = await createSimServer(app);
		const s2 = await createSimServer(app);
		const t = s1.now();
		s1.connect(A, "Alice", t - 120);
		await s1.flush();
		// Emitted on server 1 before the move, still queued when server 2's
		// session.start lands (server 1 was draining a backlog).
		const before = s1.emit(
			"debug.testGrant",
			A,
			{ cents: 11 },
			{ occurredAt: t - 30 }
		);
		s2.connect(A, "Alice", t - 10);
		await s2.flush();
		const { results } = await s1.flush();
		expect(results.get(s1.eventId(before.seq))?.status).toBe("applied");
		expect(await credits(A)).toBe(11);
	});

	test("events more than 30 s after session.end are rejected NOT_PRESENT", async () => {
		const sim = await createSimServer(app);
		const sessionId = sim.connect(A);
		await sim.flush();
		sim.disconnect(A);
		await sim.flush();
		const seq = sim.skipSeq(A);
		const res = await sim.postBatch({
			events: [
				{
					id: sim.eventId(seq),
					occurredAt: sim.now() + 40,
					payload: { cents: 5 },
					prevSeq: seq - 1,
					seq,
					sessionId,
					steamId: A,
					type: "debug.testGrant",
					v: 1,
				},
			],
			server: sim.batchBody([]).server,
		});
		expect(res.body?.results[0]).toMatchObject({
			code: "NOT_PRESENT",
			status: "rejected",
		});
	});

	test("a sweep-closed session is extended by late events after an outage", async () => {
		const sim = await createSimServer(app);
		const sessionId = sim.connect(A);
		await sim.flush();
		await GamePresenceModel.updateOne(
			{ sessionId },
			{ $set: { lastSeenAt: new Date(Date.now() - 11 * 60_000) } }
		);
		expect(await sweepPresence()).toBe(1);
		const row = sim.emit("debug.testGrant", A, { cents: 2 });
		const { results } = await sim.flush();
		expect(results.get(sim.eventId(row.seq))?.status).toBe("applied");
		const p = await GamePresenceModel.findOne({ sessionId }).lean();
		expect(p?.endedBy).toBe("sweep");
		expect(p?.endedAt?.getTime()).toBe(row.occurredAt * 1000);
	});

	test("corroboration: more sessions than heartbeat players + 2 are retried until the heartbeat confirms them", async () => {
		const sim = await createSimServer(app);
		for (const id of [A, B]) {
			sim.connect(id);
			// biome-ignore lint/performance/noAwaitInLoops: sequential on purpose
			await sim.flush();
		}
		const third = sim.connect(C);
		const first = await sim.flush();
		expect(first.results.get(third)).toMatchObject({
			code: "PRESENCE_UNCORROBORATED",
			status: "retry",
		});
		expect((await sim.heartbeat()).status).toBe(200);
		const second = await sim.flush();
		expect(second.results.get(third)?.status).toBe("applied");
	});

	test("an event naming another player requires that player on the same server", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		sim.connect(B);
		await sim.flush();
		const ok = sim.emit("debug.testTarget", A, { target: B });
		const missing = sim.emit("debug.testTarget", A, { target: C });
		const { results } = await sim.flush();
		expect(results.get(sim.eventId(ok.seq))?.status).toBe("applied");
		expect(results.get(sim.eventId(missing.seq))).toMatchObject({
			code: "NOT_PRESENT",
			status: "rejected",
		});
	});
});

describe("clock and deadlines", () => {
	test("future skew is retried (CLOCK_SKEW), backdating past the previous event is CLOCK_REGRESSION", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		const skewed = sim.emit(
			"debug.testGrant",
			A,
			{ cents: 1 },
			{
				occurredAt: sim.now() + 600,
			}
		);
		const r1 = await sim.flush();
		const res = r1.results.get(sim.eventId(skewed.seq));
		expect(res).toMatchObject({ code: "CLOCK_SKEW", status: "retry" });
		expect(res?.retryAfterMs).toBeGreaterThan(400_000);
		sim.state.outbox.length = 0;

		const sim2 = await createSimServer(app);
		sim2.connect(B);
		await sim2.flush();
		const old = sim2.emit(
			"debug.testGrant",
			B,
			{ cents: 1 },
			{
				occurredAt: sim2.now() - 13 * 86_400,
			}
		);
		const r2 = await sim2.flush();
		expect(r2.results.get(sim2.eventId(old.seq))).toMatchObject({
			code: "CLOCK_REGRESSION",
			status: "rejected",
		});
	});

	test("an immediate event received 61 s after occurredAt expires and charges nothing", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		const row = sim.emit(
			"debug.testImmediate",
			A,
			{ cents: 9 },
			{
				immediate: true,
				occurredAt: sim.now() - 61,
			}
		);
		const { results } = await sim.flush();
		expect(results.get(sim.eventId(row.seq))).toMatchObject({
			code: "DEADLINE",
			status: "expired",
		});
		expect(await credits(A)).toBe(0);
		const stored = await GameEventModel.findOne({ seq: row.seq }).lean();
		expect(stored?.status).toBe("expired");
	});
});

describe("trust, capabilities and budgets", () => {
	test("community servers cannot emit value events; debug.echo is dev-only; dev servers only accept listed SteamIDs", async () => {
		const community = await createSimServer(app, { trust: "community" });
		community.connect(A);
		const value = community.emit("debug.testGrant", A, { cents: 1 });
		const echo1 = community.emit("debug.echo", A, { data: "x" });
		const r1 = await community.flush();
		expect(r1.results.get(community.eventId(value.seq))?.code).toBe(
			"FORBIDDEN_TYPE"
		);
		expect(r1.results.get(community.eventId(echo1.seq))?.code).toBe(
			"FORBIDDEN_TYPE"
		);

		const dev = await createSimServer(app, { devSteamIds: [B], trust: "dev" });
		dev.connect(B);
		const echo2 = dev.emit("debug.echo", B, { data: "hi", n: 3 });
		const stranger = dev.connect(C);
		const r2 = await dev.flush();
		expect(r2.results.get(dev.eventId(echo2.seq))).toMatchObject({
			result: { data: "hi", n: 3 },
			status: "applied",
		});
		expect(r2.results.get(stranger)?.code).toBe("DEV_STEAMID_NOT_ALLOWED");
	});

	test("breaching an hourly budget rejects the event and suspends the token (403 SUSPENDED)", async () => {
		const sim = await createSimServer(app);
		await GameServerModel.updateOne(
			{ _id: sim.serverId },
			{ $set: { "budgets.creditsOutCents": 1000 } }
		);
		sim.connect(A);
		const ok = sim.emit("debug.testGrant", A, { cents: 600 });
		const over = sim.emit("debug.testGrant", A, { cents: 600 });
		const { results } = await sim.flush();
		expect(results.get(sim.eventId(ok.seq))?.status).toBe("applied");
		expect(results.get(sim.eventId(over.seq))).toMatchObject({
			code: "BUDGET_EXCEEDED",
			status: "rejected",
		});
		expect(await credits(A)).toBe(600);
		const server = await GameServerModel.findById(sim.serverId).lean();
		expect(server?.suspendedAt).toBeInstanceOf(Date);
		const res = await sim.request("GET", "/ping");
		expect(res.status).toBe(403);
		expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
			"SUSPENDED"
		);
	});
});

describe("install identity and tokens", () => {
	test("a re-registered server is refused (INSTALL_BOUND) until re-bound; then duplicates are detected", async () => {
		const s1 = await createSimServer(app);
		s1.connect(A);
		const body = s1.batchBody(s1.outbox);
		await s1.flush();
		const s2 = await createSimServer(app);
		const moved = new SimServer(app, s2.serverId, s2.token, s1.state);
		const refused = await moved.postBatch(body);
		expect(refused.status).toBe(409);
		expect(await rebindInstall(s1.installId, s2.serverId)).toBe(true);
		const replay = await moved.postBatch(body);
		expect(replay.body?.results[0]?.status).toBe("duplicate");
	});

	test("a cloned SQLite file: the superseded boot gets 409 BOOT_SUPERSEDED", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		const clone = sim.cloneInstall();
		clone.emit("debug.testGrant", A, { cents: 1 });
		expect((await clone.flush()).responses[0]?.status).toBe(200);
		sim.emit("debug.testGrant", A, { cents: 2 });
		expect((await sim.flush()).responses[0]?.status).toBe(409);
		const install = await GameInstallModel.findOne({
			installId: sim.installId,
		}).lean();
		expect(install?.supersededAt).toBeInstanceOf(Date);
	});

	test("token rotation: the old token works during the grace window only", async () => {
		const sim = await createSimServer(app);
		const oldToken = sim.token;
		const fresh = await rotateServerToken(sim.serverId);
		expect(fresh).toBeString();
		expect((await sim.request("GET", "/ping")).status).toBe(200);
		sim.token = fresh as string;
		expect((await sim.request("GET", "/ping")).status).toBe(200);
		await GameServerModel.updateOne(
			{ _id: sim.serverId },
			{ $set: { previousKeyExpiresAt: new Date(Date.now() - 1000) } }
		);
		sim.token = oldToken;
		expect((await sim.request("GET", "/ping")).status).toBe(401);
	});
});
