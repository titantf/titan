// HTTP checks of /api/wardrobe: signed-out catalogue, sign-in gates, the
// Idempotency-Key replay of an unlock, and the `wardrobe` flag hiding every
// route (404, nothing spent) while it is off.
import { afterEach, describe, expect, test } from "bun:test";

import { IDEMPOTENT_REPLAY_HEADER } from "@hype/contracts/idempotency";
import { mongoose, WardrobeGoalModel, WardrobeUnlockModel } from "@hype/db";
import { Hono } from "hono";

import type { AppEnv } from "../lib/http";
import type { Oid } from "../services/commerce/test-helpers";
import {
	makeUser,
	profileOf,
	setupTestDb,
	testDbUrl,
} from "../services/commerce/test-helpers";

// The server modules connect to DATABASE_URL on import.
process.env.DATABASE_URL = testDbUrl("routes");
process.env.JOBS_ENABLED = "false";
const { onError } = await import("../lib/http");
const { wardrobeRoutes } = await import("./wardrobe");
const { clearFlagsCache, setFlag } = await import("../services/core/flags");

setupTestDb("wardrobe-routes");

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
app.route("/api/wardrobe", wardrobeRoutes);
app.onError(onError);

const admin = new mongoose.Types.ObjectId();

function call(
	method: "GET" | "POST" | "PUT",
	path: string,
	user: Oid | null,
	body?: unknown,
	key: string | null = crypto.randomUUID()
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
	return app.request(`/api/wardrobe${path}`, {
		body: body === undefined ? undefined : JSON.stringify(body),
		headers,
		method,
	});
}

const codeOf = async (res: Response) =>
	((await res.json()) as { error: { code: string } }).error.code;

afterEach(async () => {
	await setFlag("wardrobe", true, admin);
	clearFlagsCache();
});

describe("GET /api/wardrobe", () => {
	test("signed out: catalogue only", async () => {
		const res = await call("GET", "", null);
		expect(res.status).toBe(200);
		const body = (await res.json()) as { items: unknown[]; owned: unknown };
		expect(body.items.length).toBeGreaterThan(0);
		expect(body.owned).toBeNull();
	});

	test("signed in: owned ids and goal", async () => {
		const u = await makeUser({ credits: 5000 });
		await call("POST", "/stance-2/unlock", u);
		await call("PUT", "/goal", u, { itemId: "taunt-kazotsky" });
		const body = (await (await call("GET", "", u)).json()) as {
			goal: string | null;
			owned: string[];
		};
		expect(body.owned).toEqual(["stance-2"]);
		expect(body.goal).toBe("taunt-kazotsky");
	});
});

describe("POST /api/wardrobe/:itemId/unlock", () => {
	test("needs a session and an Idempotency-Key", async () => {
		expect((await call("POST", "/stance-1/unlock", null)).status).toBe(401);
		const u = await makeUser({ credits: 5000 });
		const res = await call("POST", "/stance-1/unlock", u, undefined, null);
		expect(res.status).toBe(400);
		expect(await codeOf(res)).toBe("IDEMPOTENCY_KEY_REQUIRED");
		expect((await profileOf(u))?.credits).toBe(5000);
	});

	test("exact replay returns the stored answer and charges once; a new key is ALREADY_OWNED", async () => {
		const u = await makeUser({ credits: 5000 });
		const k = crypto.randomUUID();
		const first = await call("POST", "/stance-1/unlock", u, undefined, k);
		expect(first.status).toBe(200);
		const again = await call("POST", "/stance-1/unlock", u, undefined, k);
		expect(again.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true");
		expect(await again.json()).toEqual(await first.json());
		const other = await call("POST", "/stance-1/unlock", u);
		expect(other.status).toBe(409);
		expect(await codeOf(other)).toBe("ALREADY_OWNED");
		expect((await profileOf(u))?.credits).toBe(3200);
	});

	test("not enough credits is the shop's INSUFFICIENT_FUNDS", async () => {
		const u = await makeUser({ credits: 100 });
		const res = await call("POST", "/stance-1/unlock", u);
		expect(res.status).toBe(400);
		expect(await codeOf(res)).toBe("INSUFFICIENT_FUNDS");
		expect((await profileOf(u))?.credits).toBe(100);
	});

	test("an unknown item is 404 ITEM_NOT_FOUND", async () => {
		const u = await makeUser({ credits: 5000 });
		const res = await call("POST", "/nope/unlock", u);
		expect(res.status).toBe(404);
		expect(await codeOf(res)).toBe("ITEM_NOT_FOUND");
	});
});

describe("PUT /api/wardrobe/goal", () => {
	test("signed in only; validates the body", async () => {
		expect(
			(await call("PUT", "/goal", null, { itemId: "stance-1" })).status
		).toBe(401);
		const u = await makeUser();
		expect((await call("PUT", "/goal", u, { itemId: 5 })).status).toBe(400);
		const res = await call("PUT", "/goal", u, { itemId: null });
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ itemId: null });
	});
});

describe("feature flag", () => {
	test("flag off hides every route and spends nothing", async () => {
		const u = await makeUser({ credits: 5000 });
		await setFlag("wardrobe", false, admin);
		const responses = await Promise.all([
			call("GET", "", null),
			call("GET", "", u),
			call("POST", "/stance-1/unlock", u),
			call("PUT", "/goal", u, { itemId: "stance-1" }),
		]);
		for (const res of responses) {
			expect(res.status).toBe(404);
			// biome-ignore lint/performance/noAwaitInLoops: small fixed list
			expect(await codeOf(res)).toBe("NOT_FOUND");
		}
		expect((await profileOf(u))?.credits).toBe(5000);
		expect(await WardrobeUnlockModel.countDocuments({ userId: u })).toBe(0);
		expect(await WardrobeGoalModel.countDocuments({ userId: u })).toBe(0);
		// Back on: the same routes answer again.
		await setFlag("wardrobe", true, admin);
		expect((await call("GET", "", null)).status).toBe(200);
	});
});
