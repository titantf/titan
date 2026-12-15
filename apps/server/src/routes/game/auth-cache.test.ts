// Game API auth cost (performance review, finding 5):
//   - `perServerLimit` counts in this process: no MongoDB write per request,
//     the limit itself unchanged;
//   - read requests resolve their token from a cache of at most 5 s, keyed
//     by the token's sha256, bounded, positive results only. A rotation or
//     revocation made through this process drops the entry at once, a
//     server's own write drops it when that request ends (budget
//     suspension), and requests that write never use it.
// The cache is off in the other suites (they rewrite GameServer rows behind
// the API's back); it is switched on here.
import { afterAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { randomBytes } from "node:crypto";

import { GameServerModel, mongoose, RateLimitModel } from "@hype/db";

const { clearGameDb, setupGameTests } = await import(
	"../../services/game/testing/setup"
);
const { createSimServer } = await import("../../services/game/testing/sim");
const { registerTestEvents } = await import(
	"../../services/game/testing/fixtures"
);

const app = await setupGameTests();
// `debug.testGrant` (the budget suspension test) is a test-only event type.
registerTestEvents();
const { memoryRateLimits } = await import("../../lib/http");
const { resetGameAuthThrottle, setGameTokenCache } = await import("./auth");
const {
	cachedServerFromToken,
	forgetServerTokens,
	hashServerToken,
	rotateServerToken,
	SERVER_TOKEN_CACHE_MAX,
	SERVER_TOKEN_CACHE_MS,
	serverTokenCacheKeys,
} = await import("../../services/servers/game");

/** Rate-limit keys of the per-server game limiters (`<bucket>:gs:<server id>`). */
const PER_SERVER_KEY_RE = /gs:/;
const A = "76561198000000401";
const B = "76561198000000402";

type Sim = Awaited<ReturnType<typeof createSimServer>>;
const ping = (sim: Sim) => sim.request("GET", "/ping");
const codeOf = async (res: Response) =>
	((await res.json()) as { error?: { code?: string } }).error?.code ?? "";

/** Token lookups (`GameServer.findOne` by a token hash) made while `run` is in flight. */
async function tokenLookups(run: () => unknown): Promise<number> {
	const spy = spyOn(GameServerModel, "findOne");
	try {
		await run();
		return spy.mock.calls.filter(([filter]) => {
			const keys = Object.keys((filter ?? {}) as object);
			return keys.includes("apiKeyHash") || keys.includes("previousApiKeyHash");
		}).length;
	} finally {
		spy.mockRestore();
	}
}

/** What another API process (or an operator in the database) would do. */
const outOfBand = (sim: Sim, update: Record<string, unknown>) =>
	GameServerModel.updateOne({ _id: sim.serverId }, update);

beforeEach(async () => {
	await clearGameDb();
	resetGameAuthThrottle();
	memoryRateLimits.clear();
	setGameTokenCache(true);
});

afterAll(() => {
	setGameTokenCache(false);
});

describe("perServerLimit counts in memory", () => {
	test("game requests write no rate-limit row to MongoDB, and the limit still holds", async () => {
		const sim = await createSimServer(app);
		const other = await createSimServer(app);
		const statuses: number[] = [];
		for (const _ of Array.from({ length: 120 })) {
			// biome-ignore lint/performance/noAwaitInLoops: the limiter counts sequential requests
			statuses.push((await ping(sim)).status);
		}
		expect(statuses).toEqual(Array.from({ length: 120 }, () => 200));
		const over = await ping(sim);
		expect(over.status).toBe(429);
		expect(await codeOf(over)).toBe("RATE_LIMITED");
		expect(Number(over.headers.get("retry-after"))).toBeGreaterThan(0);
		// The bucket is per server.
		expect((await ping(other)).status).toBe(200);
		expect((await sim.heartbeat()).status).toBe(200);
		expect(
			await RateLimitModel.countDocuments({ key: PER_SERVER_KEY_RE })
		).toBe(0);
	}, 60_000);
});

describe("token cache on read requests", () => {
	test("a polled read asks MongoDB for the token once, and the key is the hash", async () => {
		const sim = await createSimServer(app);
		expect(await tokenLookups(() => ping(sim))).toBe(1);
		expect(
			await tokenLookups(async () => {
				for (const _ of Array.from({ length: 5 })) {
					// biome-ignore lint/performance/noAwaitInLoops: sequential polls
					expect((await ping(sim)).status).toBe(200);
				}
			})
		).toBe(0);
		expect(serverTokenCacheKeys()).toEqual([hashServerToken(sim.token)]);
		expect(JSON.stringify(serverTokenCacheKeys())).not.toContain(sim.token);
	});

	test("with the cache off (the default under test) every read asks MongoDB", async () => {
		setGameTokenCache(false);
		const sim = await createSimServer(app);
		await ping(sim);
		expect(await tokenLookups(() => ping(sim))).toBeGreaterThan(0);
		expect(serverTokenCacheKeys()).toEqual([]);
	});

	test("unknown tokens and suspended servers are never stored", async () => {
		const sim = await createSimServer(app);
		const unknown = `gs_${randomBytes(32).toString("base64url")}`;
		const res = await app.request("/api/game/v1/ping", {
			headers: { authorization: `Bearer ${unknown}` },
		});
		expect(res.status).toBe(401);
		expect(serverTokenCacheKeys()).toEqual([]);
		expect(await cachedServerFromToken("short")).toBeNull();

		await outOfBand(sim, { $set: { suspendedAt: new Date() } });
		expect((await ping(sim)).status).toBe(403);
		expect((await ping(sim)).status).toBe(403);
		expect(serverTokenCacheKeys()).toEqual([]);
		// So lifting the suspension is seen by the very next request.
		await outOfBand(sim, { $set: { suspendedAt: null } });
		expect((await ping(sim)).status).toBe(200);
	});

	test("revoking through this process cuts a cached token off at once", async () => {
		const sim = await createSimServer(app);
		expect((await ping(sim)).status).toBe(200);
		expect(serverTokenCacheKeys()).toHaveLength(1);
		const fresh = await rotateServerToken(sim.serverId, 0);
		expect(serverTokenCacheKeys()).toEqual([]);
		expect((await ping(sim)).status).toBe(401);
		sim.token = fresh as string;
		expect((await ping(sim)).status).toBe(200);
	});

	test("a suspension made through this process (staff or a failed event) cuts a cached token off at once", async () => {
		const { suspendServer, unsuspendServer } = await import(
			"../../services/game/core/budgets"
		);
		const sim = await createSimServer(app);
		expect((await ping(sim)).status).toBe(200);
		expect(serverTokenCacheKeys()).toHaveLength(1);
		expect(
			await suspendServer(new mongoose.Types.ObjectId(sim.serverId), "probe")
		).toBe(true);
		expect(serverTokenCacheKeys()).toEqual([]);
		const res = await ping(sim);
		expect(res.status).toBe(403);
		expect(await codeOf(res)).toBe("SUSPENDED");
		expect(await unsuspendServer(String(sim.serverId))).toBe(true);
		expect((await ping(sim)).status).toBe(200);
	});

	test("a rotation with grace keeps the old token, but its cache entry ends with the grace", async () => {
		const sim = await createSimServer(app);
		const old = sim.token;
		const t0 = Date.now();
		await rotateServerToken(sim.serverId, 2, new Date(t0));
		// Accepted as the previous token and cached...
		expect(await cachedServerFromToken(old, t0)).not.toBeNull();
		expect(serverTokenCacheKeys()).toEqual([hashServerToken(old)]);
		expect(
			await tokenLookups(() => cachedServerFromToken(old, t0 + 1999))
		).toBe(0);
		// ...but not for the usual 5 s: the grace ended after 2 s.
		expect(await cachedServerFromToken(old, t0 + 2000)).toBeNull();
		expect(serverTokenCacheKeys()).toEqual([]);
	});

	test("a change made by another process is seen after at most 5 s", async () => {
		const sim = await createSimServer(app);
		const t0 = Date.now();
		expect(await cachedServerFromToken(sim.token, t0)).not.toBeNull();
		// Revoked elsewhere: the row no longer accepts this token.
		await outOfBand(sim, {
			$set: { apiKeyHash: hashServerToken("x".repeat(40)) },
		});
		const stale = await cachedServerFromToken(
			sim.token,
			t0 + SERVER_TOKEN_CACHE_MS - 1
		);
		expect(String(stale?._id)).toBe(sim.serverId);
		expect(
			await cachedServerFromToken(sim.token, t0 + SERVER_TOKEN_CACHE_MS)
		).toBeNull();
		expect(serverTokenCacheKeys()).toEqual([]);
		expect(SERVER_TOKEN_CACHE_MS).toBeLessThanOrEqual(5000);
	});

	test("the 5 s count from the read, not from each hit", async () => {
		const sim = await createSimServer(app);
		const t0 = Date.now();
		await cachedServerFromToken(sim.token, t0);
		await cachedServerFromToken(sim.token, t0 + 3000);
		await cachedServerFromToken(sim.token, t0 + 4999);
		expect(
			await tokenLookups(() => cachedServerFromToken(sim.token, t0 + 5000))
		).toBe(1);
	});

	test("requests that write never use the cache", async () => {
		const sim = await createSimServer(app);
		expect((await ping(sim)).status).toBe(200);
		expect(await tokenLookups(() => sim.heartbeat())).toBeGreaterThan(0);
		// Suspended, revoked or disabled elsewhere: reads may lag (≤ 5 s),
		// writes are refused on the spot.
		expect((await ping(sim)).status).toBe(200);
		await outOfBand(sim, { $set: { suspendedAt: new Date() } });
		expect((await ping(sim)).status).toBe(200);
		const write = await sim.heartbeat();
		expect(write.status).toBe(403);
		expect(await codeOf(write)).toBe("SUSPENDED");
		// The refused write also ends the stale reads.
		expect((await ping(sim)).status).toBe(403);

		const gone = await createSimServer(app);
		expect((await ping(gone)).status).toBe(200);
		await outOfBand(gone, { $set: { enabled: false } });
		expect((await ping(gone)).status).toBe(200);
		expect((await gone.heartbeat()).status).toBe(401);
		expect((await ping(gone)).status).toBe(401);
	});

	test("a server's own write drops its entry: a budget suspension is seen by the next read", async () => {
		const sim = await createSimServer(app);
		await outOfBand(sim, { $set: { "budgets.creditsOutCents": 1000 } });
		sim.connect(A);
		await sim.flush();
		expect((await ping(sim)).status).toBe(200);
		expect(serverTokenCacheKeys()).toHaveLength(1);
		sim.emit("debug.testGrant", A, { cents: 600 });
		const over = sim.emit("debug.testGrant", A, { cents: 600 });
		const { results } = await sim.flush();
		expect(results.get(sim.eventId(over.seq))).toMatchObject({
			code: "BUDGET_EXCEEDED",
			status: "rejected",
		});
		expect(serverTokenCacheKeys()).toEqual([]);
		const res = await ping(sim);
		expect(res.status).toBe(403);
		expect(await codeOf(res)).toBe("SUSPENDED");
	});

	test("a write of one server leaves the other servers' entries alone", async () => {
		const sim = await createSimServer(app);
		const other = await createSimServer(app);
		await ping(sim);
		await ping(other);
		other.connect(B);
		await other.flush();
		expect(serverTokenCacheKeys()).toEqual([hashServerToken(sim.token)]);
	});

	test("a lookup in flight during an invalidation is answered but not stored", async () => {
		const sim = await createSimServer(app);
		const pending = cachedServerFromToken(sim.token);
		forgetServerTokens(sim.serverId);
		expect(await pending).not.toBeNull();
		expect(serverTokenCacheKeys()).toEqual([]);
		// The same for a revocation that lands while the lookup is running.
		const racing = cachedServerFromToken(sim.token);
		await rotateServerToken(sim.serverId, 0);
		await racing;
		expect(serverTokenCacheKeys()).toEqual([]);
		expect(await cachedServerFromToken(sim.token)).toBeNull();
	});

	test("the cache is bounded: the oldest entries go first", async () => {
		const count = SERVER_TOKEN_CACHE_MAX + 8;
		const tokens = Array.from(
			{ length: count },
			() => `gs_${randomBytes(32).toString("base64url")}`
		);
		await GameServerModel.insertMany(
			tokens.map((token, i) => ({
				address: `10.77.${Math.floor(i / 250)}.${i % 250}:27015`,
				alias: `Bound ${i}`,
				apiKeyHash: hashServerToken(token),
				trust: "community",
			}))
		);
		const now = Date.now();
		for (const token of tokens) {
			// biome-ignore lint/performance/noAwaitInLoops: insertion order is the point
			expect(await cachedServerFromToken(token, now)).not.toBeNull();
		}
		const keys = serverTokenCacheKeys();
		expect(keys).toHaveLength(SERVER_TOKEN_CACHE_MAX);
		expect(keys.at(-1)).toBe(hashServerToken(tokens.at(-1) as string));
		expect(keys).not.toContain(hashServerToken(tokens[0] as string));
		// Expired entries make room before live ones are dropped.
		const later = now + SERVER_TOKEN_CACHE_MS;
		await cachedServerFromToken(tokens[0] as string, later);
		expect(serverTokenCacheKeys()).toEqual([
			hashServerToken(tokens[0] as string),
		]);
	}, 60_000);
});
