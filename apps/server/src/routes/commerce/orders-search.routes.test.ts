// GET /api/commerce/exchange/orders?q: search inside the player's own orders
// (type, what moves, status, number), together with the view and the pages.
import { beforeAll, describe, expect, test } from "bun:test";

import { ExchangeOrderModel, mongoose } from "@hype/db";
import { Hono } from "hono";

import type { AppEnv } from "../../lib/http";
import { setupTestDb, testDbUrl } from "../../services/commerce/test-helpers";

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

interface OrdersBody {
	items: { invoice: number | null; status: string; type: string }[];
	page: number;
	pages: number;
	pendingCount: number;
	total: number;
}

const me = new mongoose.Types.ObjectId();
const other = new mongoose.Types.ObjectId();

async function orders(query: Record<string, string>) {
	const res = await app.request(
		`/api/commerce/exchange/orders?${new URLSearchParams(query)}`,
		{ headers: { "x-test-user": String(me) } }
	);
	expect(res.status).toBe(200);
	return (await res.json()) as OrdersBody;
}

const invoices = (body: OrdersBody) => body.items.map((o) => o.invoice);

beforeAll(async () => {
	const day = (n: number) => new Date(Date.UTC(2026, 0, n));
	await ExchangeOrderModel.create([
		{
			amount: 9,
			date: day(1),
			legacyId: 1042,
			status: "delivered",
			type: "Withdraw Gems",
			userId: me,
		},
		{
			amount: 18,
			date: day(2),
			legacyId: 1043,
			status: "pending",
			type: "Withdraw Gems",
			userId: me,
		},
		{
			amount: 500,
			date: day(3),
			legacyId: 2001,
			status: "delivered",
			type: "Buy Gems",
			userId: me,
		},
		{
			amount: 10,
			date: day(4),
			legacyId: 2002,
			status: "refunded",
			type: "Sell Gems",
			userId: me,
		},
		{
			amount: 3,
			date: day(5),
			legacyId: 3001,
			status: "awaiting_payment",
			type: "Buy Keys",
			userId: me,
		},
		{
			amount: 9,
			date: day(6),
			legacyId: 1044,
			status: "delivered",
			type: "Withdraw Gems",
			userId: other,
		},
	]);
});

describe("GET /exchange/orders?q", () => {
	test("without q every order of the view is listed as before", async () => {
		const body = await orders({ view: "all" });
		expect(body.total).toBe(5);
		// The one that waits for its card payment counts too (#4329).
		expect(body.pendingCount).toBe(2);
	});

	test("matches the type and the words of what moves, only own orders", async () => {
		expect(invoices(await orders({ q: "withdraw", view: "all" }))).toEqual([
			1043, 1042,
		]);
		// "Refined Metal" is what a withdrawal pays out and a gems purchase costs.
		expect(invoices(await orders({ q: "REFINED metal" }))).toEqual([
			2001, 1043, 1042,
		]);
	});

	test("matches the status label and the order number, # or not", async () => {
		expect(invoices(await orders({ q: "awaiting payment" }))).toEqual([3001]);
		expect(invoices(await orders({ q: "#1042" }))).toEqual([1042]);
		expect(invoices(await orders({ q: "200" }))).toEqual([2002, 2001]);
	});

	test("every word has to match the same order", async () => {
		expect(invoices(await orders({ q: "withdraw delivered" }))).toEqual([1042]);
		expect(invoices(await orders({ q: "withdraw refunded" }))).toEqual([]);
	});

	test("no match gives an empty page", async () => {
		const body = await orders({ q: "nothing" });
		expect(body.items).toEqual([]);
		expect(body.total).toBe(0);
		expect(body.pages).toBe(1);
	});

	test("searches inside the current view", async () => {
		expect(invoices(await orders({ q: "withdraw", view: "pending" }))).toEqual([
			1043,
		]);
		expect(invoices(await orders({ q: "withdraw", view: "history" }))).toEqual([
			1042,
		]);
		// The tab badge counts every pending order, whatever the search.
		expect((await orders({ q: "sell", view: "history" })).pendingCount).toBe(2);
	});

	test("pages through the matches", async () => {
		const first = await orders({ limit: "2", page: "1", q: "gems" });
		expect(first.total).toBe(4);
		expect(first.pages).toBe(2);
		expect(invoices(first)).toEqual([2002, 2001]);
		const second = await orders({ limit: "2", page: "2", q: "gems" });
		expect(invoices(second)).toEqual([1043, 1042]);
	});

	test("regex characters are plain text", async () => {
		const totals = await Promise.all(
			[".*", "(", "gems|keys", "[0-9]+", "^withdraw"].map(
				async (q) => (await orders({ q })).total
			)
		);
		expect(totals.every((n) => n === 0)).toBe(true);
	});

	test("refuses an absurdly long q", async () => {
		const res = await app.request(
			`/api/commerce/exchange/orders?q=${"a".repeat(501)}`,
			{ headers: { "x-test-user": String(me) } }
		);
		expect(res.status).toBe(400);
	});
});
