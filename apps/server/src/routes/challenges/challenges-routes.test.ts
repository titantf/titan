// HTTP-level checks of the challenges mutations (accept / disable / redeem):
// the Idempotency-Key header is required, an exact replay returns the stored
// response without granting twice, and concurrent requests with distinct keys
// cannot exceed the limits (one activation per set, event-code uses).
import {
	afterAll,
	beforeAll,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import { IDEMPOTENT_REPLAY_HEADER } from "@hype/contracts/idempotency";
import {
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeSetModel,
	ChallengeUserStateModel,
	FeatureFlagModel,
	IdempotencyRecordModel,
	mongoose,
	ProfileModel,
	UserChallengeModel,
} from "@hype/db";
import { Hono } from "hono";

import type { AppEnv } from "../../lib/http";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

const DB_URL = SERVER_TEST_DB_URL;
const HOUR = 3_600_000;

// The server modules read DATABASE_URL on import.
process.env.DATABASE_URL = DB_URL;
process.env.JOBS_ENABLED = "false";
const { onError } = await import("../../lib/http");
const { challengesRoutes } = await import("../challenges");
const { clearFlagsCache } = await import("../../services/core/flags");

/** The player routes answer only while the `challenges` flag is on. */
async function challengesFlag(enabled: boolean) {
	await FeatureFlagModel.updateOne(
		{ key: "challenges" },
		{ $set: { enabled } },
		{ upsert: true }
	);
	clearFlagsCache();
}

setDefaultTimeout(60_000);

type Oid = mongoose.Types.ObjectId;
let seq = 0;

async function makeUser() {
	seq += 1;
	const userId = new mongoose.Types.ObjectId();
	await ProfileModel.create({
		steamId: String(76_561_198_100_000_000n + BigInt(seq)),
		userId,
	});
	return userId;
}

async function makeSet(options: { code?: string; uses?: number } = {}) {
	const category = await ChallengeCategoryModel.create({ name: "General" });
	const set = await ChallengeSetModel.create({
		categoryId: category._id,
		code: options.code ?? "",
		enabled: true,
		name: `Set ${new mongoose.Types.ObjectId().toHexString()}`,
		unlockAt: new Date(Date.now() - HOUR),
		uses: options.uses ?? 0,
		usesRemaining: options.uses ?? 0,
	});
	await ChallengeModel.insertMany(
		Array.from({ length: 2 }, (_, i) => ({
			name: `Challenge ${i}`,
			points: 10,
			setId: set._id,
			unlockAt: new Date(Date.now() - HOUR),
		}))
	);
	return set;
}

const app = new Hono<AppEnv>();
app.use(async (c, next) => {
	const id = c.req.header("x-test-user");
	if (id) {
		const profile = await ProfileModel.findOne({ userId: id });
		c.set("user", { id, role: "user" } as unknown as NonNullable<
			AppEnv["Variables"]["user"]
		>);
		c.set("profile", profile as AppEnv["Variables"]["profile"]);
	} else {
		c.set("user", null);
	}
	await next();
});
app.route("/api/challenges", challengesRoutes);
app.onError(onError);

function post(
	path: string,
	user: Oid,
	body: unknown,
	key: string | null = crypto.randomUUID()
) {
	const headers: Record<string, string> = {
		"content-type": "application/json",
		"x-test-user": String(user),
	};
	if (key) {
		headers["idempotency-key"] = key;
	}
	return app.request(`/api/challenges${path}`, {
		body: JSON.stringify(body),
		headers,
		method: "POST",
	});
}

const codeOf = async (res: Response) =>
	((await res.json()) as { error: { code: string } }).error.code;

beforeAll(async () => {
	if (mongoose.connection.readyState !== 1) {
		await mongoose.connect(DB_URL);
	}
	await resetTestDatabase();
	await Promise.all(
		[
			ChallengeSetModel,
			ChallengeUserStateModel,
			IdempotencyRecordModel,
			ProfileModel,
			UserChallengeModel,
		].map((m) => m.init())
	);
	await challengesFlag(true);
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("POST /sets/:id/accept", () => {
	test("requires an Idempotency-Key", async () => {
		const user = await makeUser();
		const set = await makeSet();
		const res = await post(`/sets/${set._id}/accept`, user, {}, null);
		expect(res.status).toBe(400);
		expect(await codeOf(res)).toBe("IDEMPOTENCY_KEY_REQUIRED");
		expect(await UserChallengeModel.countDocuments({ userId: user })).toBe(0);
	});

	test("exact replay returns the stored response and accepts once", async () => {
		const user = await makeUser();
		const set = await makeSet();
		const key = crypto.randomUUID();
		const first = await post(`/sets/${set._id}/accept`, user, {}, key);
		expect(first.status).toBe(200);
		const again = await post(`/sets/${set._id}/accept`, user, {}, key);
		expect(again.status).toBe(200);
		expect(again.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true");
		expect(await again.json()).toEqual(await first.json());
		expect(await UserChallengeModel.countDocuments({ userId: user })).toBe(2);
	});

	test("concurrent accepts with distinct keys activate the set once", async () => {
		const user = await makeUser();
		const set = await makeSet();
		const results = await Promise.all(
			Array.from({ length: 5 }, () => post(`/sets/${set._id}/accept`, user, {}))
		);
		expect(results.filter((r) => r.status === 200)).toHaveLength(1);
		const codes = await Promise.all(
			results.filter((r) => r.status !== 200).map(codeOf)
		);
		expect(new Set(codes)).toEqual(new Set(["ALREADY_ACCEPTED"]));
		expect(await UserChallengeModel.countDocuments({ userId: user })).toBe(2);
	});
});

describe("POST /sets/:id/disable", () => {
	test("replay returns the stored response; a new key reports ALREADY_DISABLED", async () => {
		const user = await makeUser();
		const set = await makeSet();
		await post(`/sets/${set._id}/accept`, user, {});
		const key = crypto.randomUUID();
		const first = await post(`/sets/${set._id}/disable`, user, {}, key);
		expect(first.status).toBe(200);
		const replay = await post(`/sets/${set._id}/disable`, user, {}, key);
		expect(replay.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true");
		expect(replay.status).toBe(200);
		const fresh = await post(`/sets/${set._id}/disable`, user, {});
		expect(fresh.status).toBe(409);
		expect(await codeOf(fresh)).toBe("ALREADY_DISABLED");
	});
});

describe("POST /redeem", () => {
	test("exact replay does not consume a second use", async () => {
		const user = await makeUser();
		const set = await makeSet({ code: "REPLAY1", uses: 5 });
		const key = crypto.randomUUID();
		const first = await post("/redeem", user, { code: "replay1" }, key);
		expect(first.status).toBe(200);
		const again = await post("/redeem", user, { code: "replay1" }, key);
		expect(again.status).toBe(200);
		expect(again.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true");
		expect((await ChallengeSetModel.findById(set._id))?.usesRemaining).toBe(4);
	});

	test("same key with a different code → 409 IDEMPOTENCY_KEY_REUSED", async () => {
		const user = await makeUser();
		await makeSet({ code: "REUSEA" });
		const key = crypto.randomUUID();
		await post("/redeem", user, { code: "REUSEA" }, key);
		const res = await post("/redeem", user, { code: "REUSEB" }, key);
		expect(res.status).toBe(409);
		expect(await codeOf(res)).toBe("IDEMPOTENCY_KEY_REUSED");
	});

	test("concurrent redeems by different users never exceed the uses", async () => {
		const set = await makeSet({ code: "RACE2", uses: 2 });
		const users = await Promise.all(Array.from({ length: 6 }, makeUser));
		const results = await Promise.all(
			users.map((u) => post("/redeem", u, { code: "RACE2" }))
		);
		expect(results.filter((r) => r.status === 200)).toHaveLength(2);
		expect((await ChallengeSetModel.findById(set._id))?.usesRemaining).toBe(0);
		expect(
			await UserChallengeModel.distinct("userId", { setId: set._id })
		).toHaveLength(2);
	});
});

describe("while the challenges flag is off", () => {
	test("the player routes answer 404 and LAW modules stay up", async () => {
		const user = await makeUser();
		const set = await makeSet();
		await challengesFlag(false);
		try {
			const hub = await app.request("/api/challenges/hub", {
				headers: { "x-test-user": String(user) },
			});
			expect(hub.status).toBe(404);
			expect((await app.request("/api/challenges/community")).status).toBe(404);
			expect((await post(`/sets/${set._id}/accept`, user, {})).status).toBe(
				404
			);
			expect((await app.request("/api/challenges/law-modules")).status).toBe(
				200
			);
		} finally {
			await challengesFlag(true);
		}
	});
});
