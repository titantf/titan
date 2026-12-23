// HTTP-level checks of /api/stats/*: the admin snapshot refresh (the package's
// only mutation) is idempotent and single-flight, research data is mod-only,
// and public aggregates are cacheable.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHmac, randomUUID } from "node:crypto";
import type { BountyBoard } from "@hype/contracts/stats";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

const DB_URL = SERVER_TEST_DB_URL;
process.env.DATABASE_URL = DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	GameBountyModel,
	mongoose,
	ProfileModel,
	StatisticsSnapshotModel,
	UserModel,
} = await import("@hype/db");
const { createApp } = await import("../app");
const { auth } = await import("../services");
const { ENV } = await import("../env.server");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

interface TestUser {
	cookie: string;
}

let seq = 0;
async function makeUser(role: string): Promise<TestUser> {
	seq += 1;
	const steamId = String(76_561_198_200_000_000n + BigInt(seq));
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `${role}-${seq}`,
			role,
		},
		{ method: "admin" }
	);
	await UserModel.updateOne({ _id: user.id }, { $set: { steamId } });
	await ProfileModel.create({
		name: `${role}-${seq}`,
		steamId,
		userId: user.id,
	});
	const session = await ctx.internalAdapter.createSession(user.id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
	};
}

const call = (
	method: string,
	path: string,
	{ key, user }: { key?: string; user?: TestUser } = {}
) => {
	const headers: Record<string, string> = { origin: ORIGIN };
	if (user) {
		headers.cookie = user.cookie;
	}
	if (key) {
		headers["idempotency-key"] = key;
	}
	return app.request(path, { headers, method });
};

interface RefreshBody {
	durationMs: number;
	generatedAt: string;
}
interface ErrorBody {
	error: { code: string };
}

const REFRESH = "/api/stats/statistics/refresh";

beforeAll(async () => {
	await mongoose.connect(DB_URL);
	await resetTestDatabase();
	await Promise.all(
		Object.values(mongoose.models).map((m) => m.createIndexes())
	);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("POST /statistics/refresh", () => {
	test("requires admin and an Idempotency-Key", async () => {
		expect((await call("POST", REFRESH)).status).toBe(401);
		const mod = await makeUser("mod");
		const forbidden = await call("POST", REFRESH, {
			key: randomUUID(),
			user: mod,
		});
		expect(forbidden.status).toBe(403);
		const admin = await makeUser("admin");
		const missing = await call("POST", REFRESH, { user: admin });
		expect(missing.status).toBe(400);
		expect(((await missing.json()) as ErrorBody).error.code).toBe(
			"IDEMPOTENCY_KEY_REQUIRED"
		);
	});

	test("a replay returns the stored result without recomputing", async () => {
		const admin = await makeUser("admin");
		const key = randomUUID();
		const first = await call("POST", REFRESH, { key, user: admin });
		expect(first.status).toBe(200);
		const body = (await first.json()) as RefreshBody;
		const replay = await call("POST", REFRESH, { key, user: admin });
		expect(replay.status).toBe(200);
		expect(replay.headers.get("idempotent-replayed")).toBe("true");
		expect((await replay.json()) as RefreshBody).toEqual(body);
		const snapshot = await StatisticsSnapshotModel.findOne({
			key: "statistics",
		}).lean();
		expect(snapshot?.generatedAt.toISOString()).toBe(body.generatedAt);
	});

	test("concurrent refreshes share one computation and one snapshot", async () => {
		const admin = await makeUser("admin");
		const other = await makeUser("admin");
		const [a, b] = await Promise.all([
			call("POST", REFRESH, { key: randomUUID(), user: admin }),
			call("POST", REFRESH, { key: randomUUID(), user: other }),
		]);
		expect([a.status, b.status]).toEqual([200, 200]);
		const [ra, rb] = (await Promise.all([a.json(), b.json()])) as RefreshBody[];
		expect(ra?.generatedAt).toBe(rb?.generatedAt as string);
		expect(
			await StatisticsSnapshotModel.countDocuments({ key: "statistics" })
		).toBe(1);
	});

	test("the same key sent twice at once runs the handler once", async () => {
		const admin = await makeUser("admin");
		const key = randomUUID();
		const results = await Promise.all([
			call("POST", REFRESH, { key, user: admin }),
			call("POST", REFRESH, { key, user: admin }),
		]);
		const statuses = results.map((r) => r.status).sort();
		// Either the duplicate waits out as IN_PROGRESS or arrives after and replays.
		expect(statuses[0]).toBe(200);
		expect([200, 409]).toContain(statuses[1] as number);
		const replayed = results.filter(
			(r) => r.headers.get("idempotent-replayed") === "true"
		);
		expect(replayed.length + statuses.filter((s) => s === 409).length).toBe(1);
	});
});

describe("reads", () => {
	test("research data is moderator-only and uses ISO timestamps", async () => {
		const user = await makeUser("user");
		expect(
			(await call("GET", "/api/stats/statistics/disconnects", { user })).status
		).toBe(403);
		const mod = await makeUser("mod");
		const res = await call("GET", "/api/stats/statistics/disconnects", {
			user: mod,
		});
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ available: true, clusters: [] });
	});

	test("the bounty board ranks open bounties, hunters and the latest kills", async () => {
		const a = "76561198200009001";
		const b = "76561198200009002";
		const h = "76561198200009003";
		const placer = "76561198200009009";
		await ProfileModel.create({
			name: "Wanted A",
			steamId: a,
			userId: new mongoose.Types.ObjectId(),
		});
		const t0 = new Date("2026-12-01T00:00:00Z");
		const later = new Date("2026-12-02T00:00:00Z");
		const claimed = (amountCents: number, target: string, at: Date) => ({
			amountCents,
			claimedAt: at,
			claimedBySteamId: h,
			placedAt: t0,
			placerSteamId: placer,
			status: "claimed" as const,
			targetSteamId: target,
		});
		const head = {
			class: "pyro",
			items: [{ def: 378 }],
			team: "blu" as const,
		};
		await GameBountyModel.create([
			{
				amountCents: 500,
				placedAt: t0,
				placerSteamId: placer,
				targetSteamId: a,
			},
			{
				amountCents: 700,
				placedAt: later,
				placerSteamId: placer,
				targetSteamId: a,
			},
			{
				amountCents: 900,
				placedAt: t0,
				placerSteamId: placer,
				targetSteamId: b,
			},
			// One kill on b collected two bounties; an earlier kill on a, one.
			{ ...claimed(300, b, later), head },
			{ ...claimed(200, b, later), head },
			claimed(100, a, t0),
		]);
		const res = await call("GET", "/api/stats/leaderboards/bounties");
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toContain("public");
		const body = (await res.json()) as BountyBoard;
		expect(
			body.wanted.map((r) => [r.player.steamId, r.totalCents, r.bounties])
		).toEqual([
			[a, 1200, 2],
			[b, 900, 1],
		]);
		expect(body.wanted[0]?.player.name).toBe("Wanted A");
		expect(body.wanted[0]?.lastPlacedAt).toBe(later.toISOString());
		// No profile: the card falls back to the SteamID.
		expect(body.wanted[1]?.player.name).toBe(b);
		expect(body.hunters).toEqual([
			expect.objectContaining({
				bounties: 3,
				collectedCents: 600,
				heads: 1,
				kills: 2,
				rank: 1,
			}),
		]);
		expect(
			body.recent.map((r) => [r.target.steamId, r.cents, r.bounties])
		).toEqual([
			[b, 500, 2],
			[a, 100, 1],
		]);
		expect(body.recent[0]?.head).toMatchObject({
			class: "pyro",
			items: [{ def: 378, paint: null }],
			team: "blu",
		});
		expect(body.recent[1]?.head).toBeNull();
		expect(body.totals).toEqual({
			claimedBounties: 3,
			claimedCents: 600,
			hunters: 1,
			openBounties: 3,
			openCents: 2100,
			targets: 2,
		});
	});

	test("public leaderboards are cacheable", async () => {
		const res = await call("GET", "/api/stats/leaderboards/casino");
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toContain("public");
	});
});
