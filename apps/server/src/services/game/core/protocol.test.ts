// Foundation tests (ARCHITECTURE.md §14.1 items 7, 9–15, 17, 18): presence,
// clock, deadlines, trust and budgets, install identity and token rotation.
// Snapshots, revs and hot values, MOTD SSO, settings LWW and the v1 aliases
// are in protocol-snapshot.test.ts; shared pieces in protocol.fixtures.ts.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import {
	GameAlertModel,
	GameEventModel,
	GameInstallModel,
	GamePresenceModel,
	GameServerModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	ServerConnectModel,
	UserModel,
} from "@hype/db";

import type { App } from "../../../app";
import { rotateServerToken } from "../../servers/game";
import { registerTestEvents } from "../testing/fixtures";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, SimServer } from "../testing/sim";
import { suspendServer, unsuspendServer } from "./budgets";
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

	test("session.start saves the country the player connects from", async () => {
		const sim = await createSimServer(app);
		const stored = async () =>
			(await ProfileModel.findOne({ steamId: A }).lean())?.country;
		const join = async (country?: string) => {
			sim.connect(A, "Alice", undefined, country);
			await sim.flush();
			const now = await stored();
			sim.disconnect(A);
			await sim.flush();
			return now;
		};
		// A new player.
		expect(await join("SG")).toBe("SG");
		// The server does not know it, or sends no real code: it stays.
		expect(await join("")).toBe("SG");
		expect(await join("ZZ")).toBe("SG");
		// The newest session wins.
		expect(await join("DE")).toBe("DE");
		// The same country in the old site's spelling is left alone.
		await ProfileModel.updateOne({ steamId: A }, { country: "Germany" });
		expect(await join("DE")).toBe("Germany");
	});

	test("a replayed start of an older session does not change the country", async () => {
		const s1 = await createSimServer(app);
		const s2 = await createSimServer(app);
		const t = s1.now();
		s2.connect(A, "Alice", t - 10, "DE");
		await s2.flush();
		s1.connect(A, "Alice", t - 120, "SG");
		await s1.flush();
		expect((await ProfileModel.findOne({ steamId: A }).lean())?.country).toBe(
			"DE"
		);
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
		const sessionId = sim.connect(A, "A", sim.now() - 500);
		await sim.flush();
		await GamePresenceModel.updateOne(
			{ sessionId },
			{ $set: { lastSeenAt: new Date(Date.now() - 11 * 60_000) } }
		);
		expect(await sweepPresence()).toBe(1);
		// From the outage's backlog; a fresh one is in presence-reopen.test.ts.
		const row = sim.emit(
			"debug.testGrant",
			A,
			{ cents: 2 },
			{ occurredAt: sim.now() - 300 }
		);
		const { results } = await sim.flush();
		expect(results.get(sim.eventId(row.seq))?.status).toBe("applied");
		const p = await GamePresenceModel.findOne({ sessionId }).lean();
		expect(p?.endedBy).toBe("sweep");
		expect(p?.endedAt?.getTime()).toBe(row.occurredAt * 1000);
	});

	test("a server that went offline takes the player's 'Playing on' with it, a newer join keeps it", async () => {
		const sim = await createSimServer(app);
		const sessions = [sim.connect(A, "Alice"), sim.connect(B, "Bob")];
		await sim.flush();
		const playing = async (steamId: string) => {
			const profile = await ProfileModel.findOne({ steamId }).lean();
			return Boolean(profile?.serverIp && profile.status);
		};
		expect([await playing(A), await playing(B)]).toEqual([true, true]);
		// They joined 20 minutes ago (an event may not predate the new install).
		await ProfileModel.updateMany(
			{ steamId: { $in: [A, B] } },
			{ $set: { lastPlayedAt: new Date(Date.now() - 20 * 60_000) } }
		);
		// The server crashes: no session.end, no heartbeat for 11 minutes.
		const lastSeenAt = new Date(Date.now() - 11 * 60_000);
		await GamePresenceModel.updateMany(
			{ sessionId: { $in: sessions } },
			{ $set: { lastSeenAt } }
		);
		// Bob is on a server again since; the sweep read his old session before.
		await ProfileModel.updateOne(
			{ steamId: B },
			{ $set: { lastPlayedAt: new Date() } }
		);
		expect(await sweepPresence()).toBe(2);
		expect([await playing(A), await playing(B)]).toEqual([false, true]);
		const alice = await ProfileModel.findOne({ steamId: A }).lean();
		expect(alice?.lastPlayedAt?.getTime()).toBe(lastSeenAt.getTime());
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

	test("breaching an hourly budget holds only that event, records it once, notifies nobody and keeps the token live (#825, #1134, #1948)", async () => {
		const sim = await createSimServer(app);
		await GameServerModel.updateOne(
			{ _id: sim.serverId },
			{ $set: { "budgets.creditsOutCents": 1000 } }
		);
		sim.connect(A);
		await sim.flush();
		// A is an admin: the breach must not notify them (#1948).
		await UserModel.updateOne({ steamId: A }, { $set: { role: "admin" } });
		const admin = await UserModel.findOne({ steamId: A }).lean();
		const ok = sim.emit("debug.testGrant", A, { cents: 600 });
		const over = sim.emit("debug.testGrant", A, { cents: 600 });
		const { results } = await sim.flush();
		expect(results.get(sim.eventId(ok.seq))?.status).toBe("applied");
		// A background value event is held for replay, not dropped (#1134).
		expect(results.get(sim.eventId(over.seq))).toMatchObject({
			code: "BUDGET_HELD",
			status: "rejected",
		});
		expect(await credits(A)).toBe(600);
		const server = await GameServerModel.findById(sim.serverId).lean();
		expect(server?.suspendedAt ?? null).toBeNull();
		expect((await sim.request("GET", "/ping")).status).toBe(200);
		expect(
			await GameAlertModel.countDocuments({
				"data.field": "creditsOutCents",
				kind: "budgetExceeded",
				resolvedAt: null,
				serverId: sim.serverId,
			})
		).toBe(1);
		// A second breach in the same hour adds no alert; a grant that fits and
		// an event of another class still apply.
		const again = sim.emit("debug.testGrant", A, { cents: 600 });
		const fits = sim.emit("debug.testGrant", A, { cents: 300 });
		const other = sim.emit("debug.testLimited", A, { n: 1 });
		const next = await sim.flush();
		expect(next.results.get(sim.eventId(again.seq))?.code).toBe("BUDGET_HELD");
		expect(next.results.get(sim.eventId(fits.seq))?.status).toBe("applied");
		expect(next.results.get(sim.eventId(other.seq))?.status).toBe("applied");
		expect(await credits(A)).toBe(900);
		expect(
			await GameAlertModel.countDocuments({
				kind: "budgetExceeded",
				serverId: sim.serverId,
			})
		).toBe(1);
		expect(
			await NotificationModel.countDocuments({
				recipientId: admin?._id,
				type: { $regex: "^game\\.server\\." },
			})
		).toBe(0);
	});

	test("unsuspending a server resolves its open suspended alerts (#825)", async () => {
		const sim = await createSimServer(app);
		const id = new mongoose.Types.ObjectId(sim.serverId);
		expect(await suspendServer(id, "staff check")).toBe(true);
		expect(
			await GameAlertModel.countDocuments({
				kind: "suspended",
				resolvedAt: null,
				serverId: id,
			})
		).toBe(1);
		expect(await unsuspendServer(String(sim.serverId))).toBe(true);
		expect(
			await GameAlertModel.countDocuments({
				kind: "suspended",
				resolvedAt: null,
				serverId: id,
			})
		).toBe(0);
		expect((await sim.request("GET", "/ping")).status).toBe(200);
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
