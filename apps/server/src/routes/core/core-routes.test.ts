// HTTP-level checks for core mutations: Idempotency-Key replay/concurrency on
// referral claims and trade-secret rotation, and the /me DTO shape.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHmac, randomUUID } from "node:crypto";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

const DB_URL = SERVER_TEST_DB_URL;
process.env.DATABASE_URL = DB_URL;
process.env.JOBS_ENABLED = "false";

const { IDEMPOTENCY_HEADER, IDEMPOTENT_REPLAY_HEADER } = await import(
	"@hype/contracts"
);
const {
	IdempotencyRecordModel,
	LedgerEntryModel,
	mongoose,
	PostModel,
	ProfileModel,
	ReferralModel,
	UserModel,
} = await import("@hype/db");
const { createApp } = await import("../../app");
const { auth } = await import("../../services");
const { ENV } = await import("../../env.server");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

interface TestUser {
	cookie: string;
	id: string;
	steamId: string;
}

let seq = 0;
async function makeUser(): Promise<TestUser> {
	seq += 1;
	const steamId = String(76_561_198_200_000_000n + BigInt(seq));
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `core-${seq}`,
			steamId,
		},
		{ method: "admin" }
	);
	await ProfileModel.create({
		name: `core-${seq}`,
		steamId,
		userId: new mongoose.Types.ObjectId(user.id),
	});
	const session = await ctx.internalAdapter.createSession(user.id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
		id: user.id,
		steamId,
	};
}

const post = (
	path: string,
	user: TestUser,
	body: unknown,
	key: string | null = randomUUID()
) =>
	app.request(path, {
		body: JSON.stringify(body),
		headers: {
			"content-type": "application/json",
			cookie: user.cookie,
			origin: ORIGIN,
			...(key ? { [IDEMPOTENCY_HEADER]: key } : {}),
		},
		method: "POST",
	});

const errorCode = async (res: Response) =>
	((await res.json()) as { error: { code: string } }).error.code;

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all([
		UserModel.init(),
		ProfileModel.init(),
		ReferralModel.init(),
		LedgerEntryModel.init(),
		IdempotencyRecordModel.init(),
	]);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("POST /api/core/referrals/claim", () => {
	test("requires an Idempotency-Key", async () => {
		const [referrer, newbie] = [await makeUser(), await makeUser()];
		const res = await post(
			"/api/core/referrals/claim",
			newbie,
			{ code: referrer.steamId },
			null
		);
		expect(res.status).toBe(400);
	});

	test("an exact retry replays the original success instead of ALREADY_REFERRED", async () => {
		const [referrer, newbie] = [await makeUser(), await makeUser()];
		const key = randomUUID();
		const body = { code: referrer.steamId };
		const first = await post("/api/core/referrals/claim", newbie, body, key);
		expect(first.status).toBe(200);
		const firstJson = await first.json();

		const replay = await post("/api/core/referrals/claim", newbie, body, key);
		expect(replay.status).toBe(200);
		expect(replay.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true");
		expect(await replay.json()).toEqual(firstJson);

		// A new attempt (new key) gets the real domain code.
		const again = await post("/api/core/referrals/claim", newbie, body);
		expect(again.status).toBe(409);
		expect(await errorCode(again)).toBe("ALREADY_REFERRED");

		// Same key, different payload.
		const reused = await post(
			"/api/core/referrals/claim",
			newbie,
			{ code: "123" },
			key
		);
		expect(reused.status).toBe(409);
		expect(await errorCode(reused)).toBe("IDEMPOTENCY_KEY_REUSED");

		expect(
			await ReferralModel.countDocuments({
				referredId: new mongoose.Types.ObjectId(newbie.id),
			})
		).toBe(1);
	});

	test("concurrent duplicates record one referral and pay nothing yet", async () => {
		const [referrer, newbie] = [await makeUser(), await makeUser()];
		const key = randomUUID();
		const body = { code: referrer.steamId };
		const results = await Promise.all([
			post("/api/core/referrals/claim", newbie, body, key),
			post("/api/core/referrals/claim", newbie, body, key),
			post("/api/core/referrals/claim", newbie, body),
			post("/api/core/referrals/claim", newbie, body),
		]);
		const statuses = results.map((r) => r.status);
		expect(statuses.filter((s) => s === 200).length).toBeGreaterThanOrEqual(1);
		for (const s of statuses) {
			expect([200, 409]).toContain(s);
		}
		const referred = new mongoose.Types.ObjectId(newbie.id);
		expect(await ReferralModel.countDocuments({ referredId: referred })).toBe(
			1
		);
		const profile = await ProfileModel.findOne({ steamId: newbie.steamId })
			.select({ gems: 1 })
			.lean();
		// A claim only records the referral: the reward is paid later, once
		// (services/core/referral-rewards.test.ts).
		expect(profile?.gems).toBe(0);
		expect(
			(await ReferralModel.findOne({ referredId: referred }).lean())?.status
		).toBe("waiting");
		// The page route and the check route answer for the new account.
		const check = await post("/api/core/referrals/check", newbie, {});
		expect(check.status).toBe(200);
		expect(await check.json()).toEqual({ checked: 1, closed: 0, paid: 0 });
		const page = await app.request("/api/core/referrals", {
			headers: { cookie: newbie.cookie, origin: ORIGIN },
		});
		expect(page.status).toBe(200);
		const overview = (await page.json()) as {
			invitedBy: { state: string } | null;
			items: unknown[];
			rules: { rewardGems: number };
		};
		expect(overview.invitedBy?.state).toBe("waiting");
		expect(overview.items).toEqual([]);
		expect(overview.rules.rewardGems).toBe(5000);
	});
});

describe("POST /api/core/settings/trade-secret", () => {
	test("a retried rotate returns the same secret", async () => {
		const user = await makeUser();
		const key = randomUUID();
		const first = await post("/api/core/settings/trade-secret", user, {}, key);
		expect(first.status).toBe(200);
		const { tradeSecret } = (await first.json()) as { tradeSecret: string };
		const replay = await post("/api/core/settings/trade-secret", user, {}, key);
		expect(replay.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true");
		expect(((await replay.json()) as { tradeSecret: string }).tradeSecret).toBe(
			tradeSecret
		);
		const stored = await ProfileModel.findOne({ steamId: user.steamId })
			.select({ secretKey: 1 })
			.lean();
		expect(stored?.secretKey).toBe(tradeSecret);
	});
});

describe("GET /api/core/me", () => {
	test("returns the allow-listed profile DTO", async () => {
		const user = await makeUser();
		const res = await app.request("/api/core/me", {
			headers: { cookie: user.cookie, origin: ORIGIN },
		});
		expect(res.status).toBe(200);
		const me = (await res.json()) as { profile: Record<string, unknown> };
		expect(me.profile.steamId).toBe(user.steamId);
		expect(me.profile).not.toHaveProperty("_id");
		expect(me.profile).not.toHaveProperty("__v");
		expect(me.profile).not.toHaveProperty("secretKey");
		expect(typeof me.profile.id).toBe("string");
	});
});

describe("GET /api/core/viewer", () => {
	test("answers 200 null when signed out (no 401 noise)", async () => {
		const res = await app.request("/api/core/viewer");
		expect(res.status).toBe(200);
		expect(await res.json()).toBeNull();
	});

	test("returns the same DTO as /me when signed in", async () => {
		const user = await makeUser();
		const headers = { cookie: user.cookie, origin: ORIGIN };
		const [viewer, me] = await Promise.all([
			app.request("/api/core/viewer", { headers }),
			app.request("/api/core/me", { headers }),
		]);
		expect(viewer.status).toBe(200);
		expect(await viewer.json()).toEqual(await me.json());
	});
});

describe("POST /api/core/presence", () => {
	test("duplicate beats (reloads, tabs) are skipped, never 429", async () => {
		const user = await makeUser();
		const statuses: number[] = [];
		const skipped: boolean[] = [];
		for (let i = 0; i < 8; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: beats must arrive in order
			const res = await post("/api/core/presence", user, {}, null);
			statuses.push(res.status);
			skipped.push(
				((await res.json()) as { skipped?: boolean }).skipped === true
			);
		}
		expect(statuses.every((s) => s === 200)).toBe(true);
		expect(skipped).toEqual([false, true, true, true, true, true, true, true]);
		const profile = await ProfileModel.findOne({ steamId: user.steamId })
			.select({ lastSeenWebAt: 1 })
			.lean();
		expect(profile?.lastSeenWebAt).toBeInstanceOf(Date);
	});
});

describe("GET /api/core/legacy/:kind/:legacyId", () => {
	test("resolves an imported legacy id to the current id", async () => {
		const legacyPost = await PostModel.create({
			legacyId: 4242,
			message: "old",
		});
		const res = await app.request("/api/core/legacy/post/4242");
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ id: String(legacyPost._id) });

		expect((await app.request("/api/core/legacy/post/4243")).status).toBe(404);
		expect((await app.request("/api/core/legacy/post/abc")).status).toBe(400);
		expect((await app.request("/api/core/legacy/user/1")).status).toBe(400);
	});
});
