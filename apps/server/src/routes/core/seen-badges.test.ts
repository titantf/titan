// "New" badges a player has opened: PUT /api/core/seen-badges and the
// `seenBadges` list on /me and /viewer, through the real app and Better Auth
// sessions. Add-only, per account, capped, and safe to send twice.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { SEEN_BADGE_IDS_PER_CALL, SEEN_BADGES_MAX } from "@hype/contracts/core";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { mongoose, ProfileModel, SessionModel, UserModel } = await import(
	"@hype/db"
);
const { createApp } = await import("../../app");
const { auth } = await import("../../services");
const { ENV } = await import("../../env.server");
const { addSeenBadges, seenBadgesOf } = await import(
	"../../services/core/seen-badges"
);

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
const PATH = "/api/core/seen-badges";
const VIEWER_PATHS = ["/api/core/me", "/api/core/viewer"];

interface Device {
	cookie: string;
}
interface TestUser extends Device {
	id: string;
}
interface ListBody {
	seenBadges: string[];
}
interface ErrorBody {
	error: { code: string };
}

async function login(userId: string): Promise<Device> {
	const ctx = await auth.$context;
	const session = await ctx.internalAdapter.createSession(userId);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
	};
}

let seq = 0;
async function makeUser(): Promise<TestUser> {
	seq += 1;
	const steamId = String(76_561_198_310_000_000n + BigInt(seq));
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `badge-${seq}`,
			steamId,
		},
		{ method: "admin" }
	);
	await ProfileModel.create({
		name: `badge-${seq}`,
		steamId,
		userId: new mongoose.Types.ObjectId(user.id),
	});
	return { id: user.id, ...(await login(user.id)) };
}

const call = (method: string, path: string, as?: Device, body?: unknown) =>
	app.request(path, {
		...(body === undefined ? {} : { body: JSON.stringify(body) }),
		headers: {
			"content-type": "application/json",
			origin: ORIGIN,
			...(as ? { cookie: as.cookie } : {}),
		},
		method,
	});

const put = (as: Device | undefined, ids: unknown) =>
	call("PUT", PATH, as, { ids });

const listOf = async (res: Response) =>
	((await res.json()) as ListBody).seenBadges;

const codeOf = async (res: Response) =>
	((await res.json()) as ErrorBody).error.code;

const storedOf = async (userId: string) =>
	(await ProfileModel.findOne({ userId }).select({ seenBadges: 1 }).lean())
		?.seenBadges;

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all([
		UserModel.init(),
		ProfileModel.init(),
		SessionModel.init(),
	]);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("PUT /api/core/seen-badges", () => {
	test("signed out is 401 and writes nothing", async () => {
		const res = await put(undefined, ["arcade"]);
		expect(res.status).toBe(401);
		expect(await codeOf(res)).toBe("UNAUTHORIZED");
	});

	test("adding the same id twice stores one entry", async () => {
		const user = await makeUser();
		const first = await put(user, ["arcade"]);
		expect(first.status).toBe(200);
		expect(await listOf(first)).toEqual(["arcade"]);

		const second = await put(user, ["arcade"]);
		expect(second.status).toBe(200);
		expect(await listOf(second)).toEqual(["arcade"]);
		expect(await storedOf(user.id)).toEqual(["arcade"]);
	});

	test("a repeated id inside one call is stored once", async () => {
		const user = await makeUser();
		const res = await put(user, ["titan-farm", "arcade", "titan-farm"]);
		expect(await listOf(res)).toEqual(["titan-farm", "arcade"]);
	});

	test("answers the full list: stored ids keep their place, new ones follow", async () => {
		const user = await makeUser();
		await put(user, ["arcade"]);
		const res = await put(user, ["titan-farm", "arcade", "guilds"]);
		expect(await listOf(res)).toEqual(["arcade", "titan-farm", "guilds"]);
	});

	test("never removes: a call without an earlier id keeps it", async () => {
		const user = await makeUser();
		await put(user, ["arcade", "titan-farm"]);
		const res = await put(user, ["guilds"]);
		expect(await listOf(res)).toEqual(["arcade", "titan-farm", "guilds"]);
	});

	test("a bad id is 400 and stores nothing, also next to a good one", async () => {
		const user = await makeUser();
		const bad = [
			"Arcade",
			"-arcade",
			"titan_farm",
			"titan farm",
			"",
			"a".repeat(41),
			"$where",
			"a.b",
		];
		const refused = await Promise.all(
			bad.map((id) => put(user, ["arcade", id]))
		);
		expect(refused.map((res) => res.status)).toEqual(bad.map(() => 400));
		expect(await Promise.all(refused.map(codeOf))).toEqual(
			bad.map(() => "VALIDATION_ERROR")
		);
		expect((await put(user, [7])).status).toBe(400);
		expect((await put(user, "arcade")).status).toBe(400);
		expect((await call("PUT", PATH, user, {})).status).toBe(400);
		expect(await storedOf(user.id)).toEqual([]);
	});

	test("takes 1 to 20 ids per call", async () => {
		const user = await makeUser();
		expect((await put(user, [])).status).toBe(400);
		const tooMany = Array.from(
			{ length: SEEN_BADGE_IDS_PER_CALL + 1 },
			(_, i) => `many-${i}`
		);
		expect((await put(user, tooMany)).status).toBe(400);
		expect(await storedOf(user.id)).toEqual([]);

		const full = tooMany.slice(0, SEEN_BADGE_IDS_PER_CALL);
		const res = await put(user, full);
		expect(res.status).toBe(200);
		expect(await listOf(res)).toEqual(full);
	});

	test("the longest and shortest valid ids are stored", async () => {
		const user = await makeUser();
		const longest = `a${"-".repeat(38)}9`;
		const res = await put(user, ["a", "7", longest]);
		expect(res.status).toBe(200);
		expect(await listOf(res)).toEqual(["a", "7", longest]);
	});

	test("one account's list never changes another's", async () => {
		const a = await makeUser();
		const b = await makeUser();
		await put(a, ["arcade"]);
		expect(await listOf(await put(b, ["titan-farm"]))).toEqual(["titan-farm"]);
		expect(await storedOf(a.id)).toEqual(["arcade"]);
	});

	test("two devices of one account share the list", async () => {
		const user = await makeUser();
		const phone = await login(user.id);
		await put(user, ["arcade"]);
		expect(await listOf(await put(phone, ["titan-farm"]))).toEqual([
			"arcade",
			"titan-farm",
		]);
		const me = await call("GET", "/api/core/me", user);
		expect(await listOf(me)).toEqual(["arcade", "titan-farm"]);
	});

	test("calls at the same moment lose no id and store no id twice", async () => {
		const user = await makeUser();
		const phone = await login(user.id);
		const answers = await Promise.all([
			put(user, ["arcade", "titan-farm"]),
			put(phone, ["titan-farm", "guilds"]),
			put(user, ["guilds", "arcade"]),
		]);
		expect(answers.map((res) => res.status)).toEqual([200, 200, 200]);
		const stored = (await storedOf(user.id)) ?? [];
		expect([...stored].sort()).toEqual(["arcade", "guilds", "titan-farm"]);
	});

	test("the stored list stops at the cap and keeps the oldest ids", async () => {
		const user = await makeUser();
		const ids = Array.from(
			{ length: SEEN_BADGES_MAX + 15 },
			(_, i) => `b-${i}`
		);
		let last: string[] = [];
		for (let i = 0; i < ids.length; i += SEEN_BADGE_IDS_PER_CALL) {
			// biome-ignore lint/performance/noAwaitInLoops: the cap keeps the oldest ids, so the calls run in order
			const res = await put(user, ids.slice(i, i + SEEN_BADGE_IDS_PER_CALL));
			expect(res.status).toBe(200);
			last = await listOf(res);
		}
		expect(last).toEqual(ids.slice(0, SEEN_BADGES_MAX));
		expect(await storedOf(user.id)).toEqual(ids.slice(0, SEEN_BADGES_MAX));
		// An id that is already stored is still accepted at the cap.
		const again = await put(user, ["b-0"]);
		expect(again.status).toBe(200);
		expect(await listOf(again)).toHaveLength(SEEN_BADGES_MAX);
	});

	test("a profile from before the field existed starts empty and takes ids", async () => {
		const user = await makeUser();
		await ProfileModel.collection.updateOne(
			{ userId: new mongoose.Types.ObjectId(user.id) },
			{ $unset: { seenBadges: "" } }
		);
		const before = await call("GET", "/api/core/viewer", user);
		expect(await listOf(before)).toEqual([]);
		expect(await listOf(await put(user, ["arcade"]))).toEqual(["arcade"]);
	});

	test("the write answers null for a profile that is gone (the route's 404)", async () => {
		expect(
			await addSeenBadges(new mongoose.Types.ObjectId(), ["arcade"])
		).toBeNull();
	});
});

describe("seenBadges on /me and /viewer", () => {
	test("a new account has an empty list", async () => {
		const user = await makeUser();
		const answers = await Promise.all(
			VIEWER_PATHS.map((path) => call("GET", path, user))
		);
		expect(answers.map((res) => res.status)).toEqual([200, 200]);
		expect(await Promise.all(answers.map(listOf))).toEqual([[], []]);
	});

	test("both return the list after a write", async () => {
		const user = await makeUser();
		await put(user, ["arcade", "titan-farm"]);
		const answers = await Promise.all(
			VIEWER_PATHS.map((path) => call("GET", path, user))
		);
		expect(await Promise.all(answers.map(listOf))).toEqual([
			["arcade", "titan-farm"],
			["arcade", "titan-farm"],
		]);
	});

	test("both return the worn flair, null without any (#1604)", async () => {
		const user = await makeUser();
		const worn = async () => {
			const answers = await Promise.all(
				VIEWER_PATHS.map((path) => call("GET", path, user))
			);
			const bodies = await Promise.all(answers.map((res) => res.json()));
			return bodies.map((body) => (body as { flair: unknown }).flair);
		};
		expect(await worn()).toEqual([null, null]);
		await ProfileModel.updateOne(
			{ userId: new mongoose.Types.ObjectId(user.id) },
			{ $set: { flair: { hat: "hat-party" } } }
		);
		expect(await worn()).toEqual([{ hat: "hat-party" }, { hat: "hat-party" }]);
	});

	test("signed out: /viewer is null and /me is 401", async () => {
		const viewer = await call("GET", "/api/core/viewer");
		expect(viewer.status).toBe(200);
		expect(await viewer.json()).toBeNull();
		expect((await call("GET", "/api/core/me")).status).toBe(401);
	});

	test("values that are not badge ids never reach the client", () => {
		expect(
			seenBadgesOf({
				seenBadges: ["arcade", "Not An Id", 7, null, "arcade", "titan-farm"],
			})
		).toEqual(["arcade", "titan-farm"]);
		expect(seenBadgesOf(null)).toEqual([]);
		expect(seenBadgesOf({})).toEqual([]);
	});
});
