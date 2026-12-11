// HTTP-level checks of the commerce spend routes: the Idempotency-Key header
// is required, an exact replay returns the stored response without charging
// again, and concurrent requests cannot overspend.
import { describe, expect, test } from "bun:test";

import { IDEMPOTENT_REPLAY_HEADER } from "@hype/contracts/idempotency";
import { InventoryItemModel, StockModel } from "@hype/db";
import { Hono } from "hono";

import type { AppEnv } from "../../lib/http";
import type { Oid } from "../../services/commerce/test-helpers";
import {
	makeItem,
	makeUser,
	profileOf,
	setupTestDb,
	testDbUrl,
} from "../../services/commerce/test-helpers";

// The server modules connect to DATABASE_URL on import.
process.env.DATABASE_URL = testDbUrl("routes");
process.env.JOBS_ENABLED = "false";
const { onError } = await import("../../lib/http");
const { commerceRoutes } = await import("../commerce");

setupTestDb("routes");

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
app.route("/api/commerce", commerceRoutes);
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
	return app.request(`/api/commerce${path}`, {
		body: JSON.stringify(body),
		headers,
		method: "POST",
	});
}

describe("POST /shop/buy", () => {
	test("requires an Idempotency-Key", async () => {
		const u = await makeUser({ credits: 1000 });
		const itemId = await makeItem({ price: 100 });
		const res = await post("/shop/buy", u, { itemId }, null);
		expect(res.status).toBe(400);
		expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
			"IDEMPOTENCY_KEY_REQUIRED"
		);
		expect((await profileOf(u))?.credits).toBe(1000);
	});

	test("exact replay returns the stored response and charges once", async () => {
		const u = await makeUser({ credits: 1000 });
		const itemId = await makeItem({ price: 400 });
		const key = crypto.randomUUID();
		const first = await post("/shop/buy", u, { itemId }, key);
		expect(first.status).toBe(200);
		const second = await post("/shop/buy", u, { itemId }, key);
		expect(second.status).toBe(200);
		expect(second.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true");
		expect(await second.json()).toEqual(await first.json());
		expect((await profileOf(u))?.credits).toBe(600);
		expect(await InventoryItemModel.countDocuments({ userId: u })).toBe(1);
	});

	test("same key, different item → 409 IDEMPOTENCY_KEY_REUSED", async () => {
		const u = await makeUser({ credits: 1000 });
		const a = await makeItem({ price: 100 });
		const b = await makeItem({ price: 100 });
		const key = crypto.randomUUID();
		await post("/shop/buy", u, { itemId: a }, key);
		const res = await post("/shop/buy", u, { itemId: b }, key);
		expect(res.status).toBe(409);
		expect((await profileOf(u))?.credits).toBe(900);
	});

	test("concurrent purchases with distinct keys cannot overspend", async () => {
		const u = await makeUser({ credits: 1000 });
		const itemId = await makeItem({ price: 400 });
		const results = await Promise.all(
			Array.from({ length: 6 }, () => post("/shop/buy", u, { itemId }))
		);
		expect(results.filter((r) => r.status === 200)).toHaveLength(2);
		expect((await profileOf(u))?.credits).toBe(200);
	});
});

describe("POST /exchange/withdraw and /exchange/sell", () => {
	test("replay after stock ran out returns the original order", async () => {
		await StockModel.deleteMany({});
		await StockModel.create({ priceCents: 5, quantity: 1, type: "refined" });
		const u = await makeUser({ gems: 5000 });
		const key = crypto.randomUUID();
		const first = await post("/exchange/withdraw", u, { refined: 1 }, key);
		expect(first.status).toBe(200);
		const again = await post("/exchange/withdraw", u, { refined: 1 }, key);
		expect(again.status).toBe(200);
		expect(again.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true");
		expect((await profileOf(u))?.gems).toBe(4000);
	});

	test("concurrent sells with distinct keys are capped by the balance", async () => {
		const u = await makeUser({ gems: 100 });
		const results = await Promise.all(
			Array.from({ length: 5 }, () => post("/exchange/sell", u, { gems: 100 }))
		);
		expect(results.filter((r) => r.status === 200)).toHaveLength(1);
		expect((await profileOf(u))?.credits).toBe(3000);
	});
});

describe("POST /checkout", () => {
	test("rejects client-chosen Polar parameters", async () => {
		const u = await makeUser();
		const res = await post("/checkout", u, {
			discountId: "disc_1",
			products: ["prod_x"],
			slug: "giftcard",
		});
		expect(res.status).toBe(400);
	});
});
