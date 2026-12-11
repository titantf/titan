// HTTP-level checks of the Marketplace sales, buy order and item trade routes:
// who may call what, validation, public reads without private fields,
// idempotent replays of the routes that move credits or items.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHmac, randomUUID } from "node:crypto";

import type { Types } from "mongoose";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	InventoryItemModel,
	MarketBuyOrderModel,
	MarketSaleModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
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
async function makeUser(startCredits = 0): Promise<TestUser> {
	seq += 1;
	const steamId = String(76_561_198_300_000_000n + BigInt(seq));
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `exchange-${seq}`,
			role: "user",
		},
		{ method: "admin" }
	);
	await UserModel.updateOne({ _id: user.id }, { $set: { steamId } });
	await ProfileModel.create({
		credits: startCredits,
		name: `exchange-${seq}`,
		steamId,
		userId: user.id,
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

const call = (
	method: string,
	path: string,
	{
		body,
		key,
		user,
	}: { body?: unknown; key?: string | null; user?: TestUser } = {}
) => {
	const headers: Record<string, string> = { origin: ORIGIN };
	if (user) {
		headers.cookie = user.cookie;
	}
	const idemKey = key === undefined ? randomUUID() : key;
	if (method !== "GET" && idemKey) {
		headers["idempotency-key"] = idemKey;
	}
	if (body !== undefined) {
		headers["content-type"] = "application/json";
	}
	return app.request(`/api/market${path}`, {
		body: body === undefined ? undefined : JSON.stringify(body),
		headers,
		method,
	});
};

interface ErrorBody {
	error: { code: string; details?: Record<string, unknown> };
}
const codeOf = async (res: Response) =>
	((await res.json()) as ErrorBody).error.code;

const credits = async (u: TestUser) =>
	(await ProfileModel.findOne({ userId: u.id }).lean())?.credits ?? 0;

const makeItem = (price = 1000) =>
	StoreItemModel.create({ name: "Exchange Hat", price, quality: "Rare" });

const give = (u: TestUser, itemId: Types.ObjectId) =>
	InventoryItemModel.create({ itemId, steamId: u.steamId, userId: u.id });

const place = (user: TestUser, itemId: unknown, price = 4.1, quantity = 1) =>
	call("POST", "/orders", {
		body: { itemId: String(itemId), price, quantity },
		user,
	});

beforeAll(async () => {
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("who may call what", () => {
	test("signed out: public reads answer, everything else is 401", async () => {
		const item = await makeItem();
		const id = String(item._id);
		for (const path of ["summary", "history", "sales", "orders", "listings"]) {
			// biome-ignore lint/performance/noAwaitInLoops: a handful of requests
			const res = await call("GET", `/items/${id}/${path}`);
			expect(res.status).toBe(200);
		}
		const fake = "0123456789abcdef01234567";
		const closed: [string, string, unknown?][] = [
			["GET", `/items/${id}/me`],
			["GET", "/orders/mine"],
			["GET", "/orders/summary"],
			["GET", "/sales/mine"],
			["GET", `/listings/${fake}/trade`],
			["POST", "/orders", { itemId: id, price: 1, quantity: 1 }],
			["POST", "/orders/sell", { inventoryItemId: fake, minPrice: 100 }],
			["POST", `/orders/${fake}/cancel`],
			["POST", `/listings/${fake}/trade`, {}],
		];
		for (const [method, path, body] of closed) {
			// biome-ignore lint/performance/noAwaitInLoops: a handful of requests
			const res = await call(method, path, { body });
			expect([method, path, res.status]).toEqual([method, path, 401]);
		}
		expect((await call("GET", "/items/not-an-item/summary")).status).toBe(404);
		expect((await call("GET", `/items/${fake}/sales`)).status).toBe(404);
	});

	test("only the owner sees and cancels an order", async () => {
		const owner = await makeUser(5000);
		const other = await makeUser(5000);
		const item = await makeItem();
		const res = await place(owner, item._id, 4.1, 2);
		expect(res.status).toBe(201);
		const order = (await res.json()) as { held: number; id: string };
		expect(order.held).toBe(820);
		const cancel = await call("POST", `/orders/${order.id}/cancel`, {
			user: other,
		});
		expect(cancel.status).toBe(404);
		expect(await credits(owner)).toBe(5000 - 820);
		const mine = (await (
			await call("GET", "/orders/mine", { user: other })
		).json()) as { items: unknown[] };
		expect(mine.items).toEqual([]);
		const held = (await (
			await call("GET", "/orders/summary", { user: owner })
		).json()) as { held: number; open: number };
		expect(held).toMatchObject({ held: 820, open: 1 });
		const state = (await (
			await call("GET", `/items/${String(item._id)}/me`, { user: other })
		).json()) as { myOrder: unknown; sellNow: number | null };
		expect(state).toMatchObject({ myOrder: null, sellNow: 410 });
		const done = await call("POST", `/orders/${order.id}/cancel`, {
			user: owner,
		});
		expect(done.status).toBe(200);
		expect(await credits(owner)).toBe(5000);
	});
});

describe("validation", () => {
	test("bad bodies are refused before anything moves", async () => {
		const user = await makeUser(5000);
		const item = await makeItem();
		const id = String(item._id);
		const bad: unknown[] = [
			{ itemId: "nope", price: 1, quantity: 1 },
			{ itemId: id, price: 1, quantity: 0 },
			{ itemId: id, price: 1, quantity: 101 },
			{ itemId: id, price: 1, quantity: 1.5 },
			{ itemId: id, quantity: 1 },
		];
		for (const body of bad) {
			// biome-ignore lint/performance/noAwaitInLoops: a handful of requests
			const res = await call("POST", "/orders", { body, user });
			expect(res.status).toBe(400);
		}
		for (const price of ["1e2", "-1", 12.345, "0"]) {
			// biome-ignore lint/performance/noAwaitInLoops: a handful of requests
			const res = await place(user, id, price as number);
			expect(res.status).toBe(400);
		}
		// Above 2× the shop price.
		expect(await codeOf(await place(user, id, 20.01))).toBe("PRICE_TOO_HIGH");
		// More than the balance.
		const short = await place(user, id, 20, 3);
		expect(short.status).toBeGreaterThanOrEqual(400);
		expect(await codeOf(short)).toBe("INSUFFICIENT_FUNDS");
		for (const body of [
			{ inventoryItemId: id, minPrice: 0 },
			{ inventoryItemId: id, minPrice: 1.5 },
			{ inventoryItemId: id },
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: a handful of requests
			const res = await call("POST", "/orders/sell", { body, user });
			expect(res.status).toBe(400);
		}
		expect((await call("GET", `/items/${id}/history?range=1y`)).status).toBe(
			400
		);
		expect(await credits(user)).toBe(5000);
		expect(await MarketBuyOrderModel.countDocuments({ userId: user.id })).toBe(
			0
		);
		// A mutation without an Idempotency-Key is refused.
		const noKey = await call("POST", "/orders", {
			body: { itemId: id, price: 1, quantity: 1 },
			key: null,
			user,
		});
		expect(await codeOf(noKey)).toBe("IDEMPOTENCY_KEY_REQUIRED");
	});
});

describe("public reads", () => {
	test("are cacheable and carry nobody's name or id", async () => {
		const buyer = await makeUser(5000);
		const seller = await makeUser();
		const item = await makeItem();
		const id = String(item._id);
		expect((await place(buyer, id, 4.1, 3)).status).toBe(201);
		const inv = await give(seller, item._id);
		const sold = await call("POST", "/orders/sell", {
			body: { inventoryItemId: String(inv._id), minPrice: 410 },
			user: seller,
		});
		expect(sold.status).toBe(200);
		expect(await sold.json()).toMatchObject({ fee: 0, net: 410, price: 410 });
		const privateBits = [
			buyer.id,
			seller.id,
			buyer.steamId,
			seller.steamId,
			"exchange-",
			"buyerId",
			"sellerId",
			"userId",
			"steamId",
		];
		// `v` gives the viewer a fresh URL after their own action.
		for (const path of ["summary", "history", "sales", "orders"]) {
			// biome-ignore lint/performance/noAwaitInLoops: a handful of requests
			const res = await call("GET", `/items/${id}/${path}?v=${Date.now()}`);
			expect(res.status).toBe(200);
			expect(res.headers.get("cache-control") ?? "").toStartWith("public");
			const text = await res.text();
			for (const secret of privateBits) {
				expect([path, text.includes(secret)]).toEqual([path, false]);
			}
		}
		const sales = (await (
			await call("GET", `/items/${id}/sales?v=1`)
		).json()) as { items: Record<string, unknown>[] };
		expect(sales.items).toHaveLength(1);
		expect(Object.keys(sales.items[0] ?? {}).sort()).toEqual([
			"approximate",
			"counted",
			"forItems",
			"id",
			"price",
			"soldAt",
			"viaBuyOrder",
		]);
		expect(sales.items[0]).toMatchObject({ price: 410, viaBuyOrder: true });
		const book = (await (
			await call("GET", `/items/${id}/orders?v=2`)
		).json()) as { levels: unknown[]; wanted: number };
		expect(book).toMatchObject({
			levels: [{ price: 410, quantity: 2 }],
			wanted: 2,
		});
		// Own history: each side sees their own row only.
		const bought = (await (
			await call("GET", "/sales/mine?side=bought", { user: buyer })
		).json()) as { items: unknown[] };
		const soldRows = (await (
			await call("GET", "/sales/mine?side=sold", { user: buyer })
		).json()) as { items: unknown[] };
		expect([bought.items.length, soldRows.items.length]).toEqual([1, 0]);
	});
});

describe("replays", () => {
	test("placing with the same key holds the credits once", async () => {
		const buyer = await makeUser(5000);
		const item = await makeItem();
		const key = randomUUID();
		const body = { itemId: String(item._id), price: "3.00", quantity: 2 };
		const first = await call("POST", "/orders", { body, key, user: buyer });
		const again = await call("POST", "/orders", { body, key, user: buyer });
		expect([first.status, again.status]).toEqual([201, 201]);
		expect(again.headers.get("idempotent-replayed")).toBe("true");
		expect(await credits(buyer)).toBe(4400);
		// A new key for the same item is a second order: refused.
		expect(await codeOf(await place(buyer, item._id, 3, 2))).toBe(
			"ORDER_EXISTS"
		);
		expect(await credits(buyer)).toBe(4400);
	});

	test("selling twice (double click, new key) pays once", async () => {
		const buyer = await makeUser(5000);
		const seller = await makeUser();
		const item = await makeItem();
		expect((await place(buyer, item._id, 4, 5)).status).toBe(201);
		const inv = await give(seller, item._id);
		const body = { inventoryItemId: String(inv._id), minPrice: 400 };
		const results = await Promise.all(
			[0, 1, 2, 3].map(() =>
				call("POST", "/orders/sell", { body, user: seller })
			)
		);
		expect(results.filter((r) => r.status === 200)).toHaveLength(1);
		expect(await credits(seller)).toBe(400);
		expect(await MarketSaleModel.countDocuments({ sellerId: seller.id })).toBe(
			1
		);
		expect(
			await InventoryItemModel.countDocuments({
				itemId: item._id,
				userId: buyer.id,
			})
		).toBe(1);
	});

	test("cancelling twice refunds once", async () => {
		const buyer = await makeUser(5000);
		const item = await makeItem();
		const order = (await (await place(buyer, item._id, 4, 5)).json()) as {
			id: string;
		};
		const results = await Promise.all(
			[0, 1, 2].map(() =>
				call("POST", `/orders/${order.id}/cancel`, { user: buyer })
			)
		);
		expect(results.some((r) => r.status === 200)).toBe(true);
		expect(await credits(buyer)).toBe(5000);
		const closed = (await (
			await call("GET", "/orders/mine?box=closed", { user: buyer })
		).json()) as { items: { refunded: number; status: string }[] };
		expect(closed.items).toMatchObject([
			{ refunded: 2000, status: "cancelled" },
		]);
	});
});
