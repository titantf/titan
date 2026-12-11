// HTTP checks of /api/farm and /api/social/follows: sign-in, Idempotency-Key
// on every farm mutation (a replay answers the stored result and pays once),
// validated bodies, the rate limit header, and a whole web flow (plant,
// water through every stage, harvest, buy a seed, water a friend).
import {
	afterAll,
	beforeAll,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import type {
	FarmFriends,
	FarmHarvestResult,
	FarmState,
	FarmWaterResult,
} from "@hype/contracts/farm";
import { farmCrop } from "@hype/contracts/farm-catalog";
import type { FollowStatus } from "@hype/contracts/follows";
import { IDEMPOTENT_REPLAY_HEADER } from "@hype/contracts/idempotency";
import { LedgerEntryModel, mongoose, ProfileModel } from "@hype/db";
import { Hono } from "hono";

import type { AppEnv } from "../lib/http";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
const { onError } = await import("../lib/http");
const { farmRoutes } = await import("./farm");
const { followRoutes } = await import("./social/follows");
const { befriend, player, stock } = await import(
	"../services/farm/test-helpers"
);

setDefaultTimeout(60_000);

type Oid = mongoose.Types.ObjectId;

const app = new Hono<AppEnv>();
app.use(async (c, next) => {
	const id = c.req.header("x-test-user");
	c.set(
		"user",
		id
			? ({ id, role: "user" } as unknown as NonNullable<
					AppEnv["Variables"]["user"]
				>)
			: null
	);
	await next();
});
app.route("/api/farm", farmRoutes);
app.route("/api/social/follows", followRoutes);
app.onError(onError);

function send(
	method: "GET" | "POST" | "PUT",
	path: string,
	user: Oid | null,
	body?: unknown,
	{ key = crypto.randomUUID() }: { key?: string | null } = {}
) {
	const headers: Record<string, string> = {
		"content-type": "application/json",
	};
	if (user) {
		headers["x-test-user"] = String(user);
	}
	if (key && method !== "GET") {
		headers["idempotency-key"] = key;
	}
	return app.request(path, {
		body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
		headers,
		method,
	});
}

const codeOf = async (res: Response) =>
	((await res.json()) as { error: { code: string } }).error.code;

beforeAll(async () => {
	if (mongoose.connection.readyState !== 1) {
		await mongoose.connect(SERVER_TEST_DB_URL);
	}
	await resetTestDatabase();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("auth and validation", () => {
	test("signed out is 401 on every farm route", async () => {
		for (const [method, path] of [
			["GET", "/api/farm"],
			["POST", "/api/farm/water"],
			["POST", "/api/farm/harvest"],
			["GET", "/api/farm/friends"],
			["PUT", "/api/social/follows/76561198000000001"],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time (rate limits, readable failures)
			const res = await send(method, path, null, { amount: 1 });
			expect(res.status).toBe(401);
		}
	});

	test("mutations need an Idempotency-Key", async () => {
		const p = await player();
		const res = await send(
			"POST",
			"/api/farm/plant",
			p.userId,
			{
				cropId: "squash",
			},
			{ key: null }
		);
		expect(res.status).toBe(400);
		expect(await codeOf(res)).toBe("IDEMPOTENCY_KEY_REQUIRED");
	});

	test("bodies are validated: no client numbers beyond the choice", async () => {
		const p = await player();
		for (const [path, body] of [
			["/api/farm/water", { amount: 5 }],
			["/api/farm/water", { amount: -1 }],
			["/api/farm/plant", { cropId: "carrot" }],
			["/api/farm/seeds/buy", { cropId: "corn", quantity: 0 }],
			["/api/farm/seeds/buy", { cropId: "corn", quantity: 11 }],
			["/api/farm/friends/76561198000000001/water", { amount: 11 }],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time (rate limits, readable failures)
			const res = await send("POST", path, p.userId, body);
			expect(res.status).toBe(400);
		}
	});
});

describe("idempotent payouts", () => {
	test("a replayed harvest returns the stored answer and pays once", async () => {
		const p = await player();
		await stock(p.userId, {
			crop: { cropId: "corn", water: farmCrop("corn").water },
		});
		const key = crypto.randomUUID();
		const first = await send(
			"POST",
			"/api/farm/harvest",
			p.userId,
			{},
			{ key }
		);
		expect(first.status).toBe(200);
		expect(first.headers.get("x-ratelimit-limit")).toBe("90");
		const body = (await first.json()) as FarmHarvestResult;
		const replay = await send(
			"POST",
			"/api/farm/harvest",
			p.userId,
			{},
			{ key }
		);
		expect(replay.status).toBe(200);
		expect(replay.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true");
		expect(await replay.json()).toEqual(body);
		expect(
			await LedgerEntryModel.countDocuments({
				reason: "farm.harvest",
				userId: p.userId,
			})
		).toBe(1);
		const again = await send("POST", "/api/farm/harvest", p.userId, {});
		expect(again.status).toBe(409);
		expect(await codeOf(again)).toBe("NO_CROP");
	});
});

describe("a whole web flow", () => {
	test("plant, water to every stage, harvest, buy, follow and water a friend", async () => {
		const me = await player(10_000);
		const friend = await player();
		await stock(me.userId, { drips: 150, seeds: { squash: 1 } }, new Date());
		const planted = await send("POST", "/api/farm/plant", me.userId, {
			cropId: "squash",
		});
		expect(planted.status).toBe(200);
		const stages: string[] = [];
		let state = (await (
			await send("GET", "/api/farm", me.userId)
		).json()) as FarmState;
		stages.push(state.crop?.stageName ?? "");
		while (!state.canHarvest) {
			// biome-ignore lint/performance/noAwaitInLoops: each watering starts from the state the last one returned
			const res = await send("POST", "/api/farm/water", me.userId, {
				amount: 10,
			});
			expect(res.status).toBe(200);
			({ state } = (await res.json()) as FarmWaterResult);
			stages.push(state.crop?.stageName ?? "");
		}
		expect([...new Set(stages)]).toEqual([
			"Seedling",
			"Tree",
			"Fruit",
			"Harvest",
		]);
		const harvested = await send("POST", "/api/farm/harvest", me.userId);
		expect(harvested.status).toBe(200);
		const bought = await send("POST", "/api/farm/seeds/buy", me.userId, {
			cropId: "cabbage",
			quantity: 1,
		});
		expect(bought.status).toBe(200);
		const credits = (await ProfileModel.findOne({ userId: me.userId }).lean())
			?.credits;
		expect(credits).toBe(
			10_000 + farmCrop("squash").creditsCents - farmCrop("cabbage").priceCents
		);

		// Follow each other through the API: friends, but too new to water.
		const follow = await send(
			"PUT",
			`/api/social/follows/${friend.steamId}`,
			me.userId,
			{ following: true }
		);
		expect(((await follow.json()) as FollowStatus).following).toBe(true);
		await send("PUT", `/api/social/follows/${me.steamId}`, friend.userId, {
			following: true,
		});
		const status = (await (
			await send("GET", `/api/social/follows/${friend.steamId}`, me.userId)
		).json()) as FollowStatus;
		expect(status.mutualSince).not.toBeNull();
		await stock(friend.userId, { crop: { cropId: "corn", water: 0 } });
		const tooNew = await send(
			"POST",
			`/api/farm/friends/${friend.steamId}/water`,
			me.userId,
			{ amount: 5 }
		);
		expect(tooNew.status).toBe(403);
		expect(await codeOf(tooNew)).toBe("FRIENDSHIP_TOO_NEW");

		// Friends for a while (setup through the model): watering works.
		const other = await player();
		await befriend(me.userId, other.userId, 4, new Date());
		await stock(other.userId, { crop: { cropId: "corn", water: 0 } });
		const watered = await send(
			"POST",
			`/api/farm/friends/${other.steamId}/water`,
			me.userId,
			{ amount: 5 }
		);
		expect(watered.status).toBe(200);
		const list = (await (
			await send("GET", "/api/farm/friends", me.userId)
		).json()) as FarmFriends;
		expect(list.today).toBe(1);
		expect(list.items.map((i) => i.steamId).sort()).toEqual(
			[friend.steamId, other.steamId].sort()
		);
	});
});
