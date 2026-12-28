// Metal orders over HTTP: placing one changes no balance, a player has one
// waiting order at a time, only root can confirm (and the credit happens
// once, also under concurrent confirmations), rejecting and expiring credit
// nothing, and every staff action leaves an audit row.
import { describe, expect, spyOn, test } from "bun:test";

import type { MetalDesk, MetalOrder } from "@hype/contracts/exchange-hub";
import {
	ExchangeOrderModel,
	LedgerEntryModel,
	NotificationModel,
	ServerLogModel,
} from "@hype/db";

import {
	makeUser,
	type Oid,
	profileOf,
	setupTestDb,
	testDbUrl,
} from "../../services/commerce/test-helpers";

// The server modules connect to DATABASE_URL on import.
process.env.DATABASE_URL = testDbUrl("hubmetal");
process.env.JOBS_ENABLED = "false";
const { call, errorCode, json } = await import("./hub-test-app");
const { BUY_GEMS_PER_REFINED } = await import(
	"../../services/commerce/constants"
);
const { expireMetalOrders, METAL_CREDIT_PACKAGES, METAL_ORDER_TTL_HOURS } =
	await import("../../services/commerce/metal-orders");

setupTestDb("hubmetal");

const place = (as: Oid, body: unknown, key?: string | null) =>
	call("POST", "/exchange/metal", { as, body, key });
const orderOf = async (res: Response) =>
	(await json<{ order: MetalOrder }>(res)).order;
/** The database stops answering right when this row is written. */
const failOnce = (model: { create: unknown }) =>
	spyOn(model as { create: () => unknown }, "create").mockImplementationOnce(
		() => Promise.reject(new Error("connection lost"))
	);
const ledgerCount = (userId: Oid) =>
	LedgerEntryModel.countDocuments({ userId });

describe("POST /exchange/metal", () => {
	test("records a waiting order and moves no balance", async () => {
		const u = await makeUser({ credits: 700, gems: 50 });
		const res = await place(u, { refined: 5, want: "gems" });
		expect(res.status).toBe(200);
		const order = await orderOf(res);
		expect(order).toMatchObject({
			amount: 5 * BUY_GEMS_PER_REFINED,
			refined: 5,
			state: "waiting",
			want: "gems",
		});
		expect(
			new Date(order.expiresAt).getTime() - new Date(order.createdAt).getTime()
		).toBe(METAL_ORDER_TTL_HOURS * 3_600_000);
		const profile = await profileOf(u);
		expect(profile?.gems).toBe(50);
		expect(profile?.credits).toBe(700);
		expect(await ledgerCount(u)).toBe(0);
		const stored = await ExchangeOrderModel.findById(order.id).lean();
		expect(stored).toMatchObject({
			metalRefined: 5,
			status: "awaiting_trade",
			type: "Buy Gems",
		});
		// It is in the desk and in the player's pending orders.
		const desk = await json<MetalDesk>(
			await call("GET", "/exchange/metal", { as: u })
		);
		expect(desk.order?.id).toBe(order.id);
		expect(desk.gemsPerRefined).toBe(BUY_GEMS_PER_REFINED);
		const pending = await json<{ items: { id: string; status: string }[] }>(
			await call("GET", "/exchange/orders?view=pending", { as: u })
		);
		expect(pending.items.map((o) => [o.id, o.status])).toEqual([
			[order.id, "awaiting_trade"],
		]);
	});

	test("one waiting order per player; the same key replays it", async () => {
		const u = await makeUser();
		const key = crypto.randomUUID();
		const first = await place(u, { refined: 3, want: "credits" }, key);
		expect(first.status).toBe(200);
		const order = await orderOf(first);
		expect<number | undefined>(order.amount).toBe(
			METAL_CREDIT_PACKAGES.find((p) => p.refined === 3)?.creditsCents
		);
		const replay = await place(u, { refined: 3, want: "credits" }, key);
		expect(replay.status).toBe(200);
		expect((await orderOf(replay)).id).toBe(order.id);
		const second = await place(u, { refined: 1, want: "gems" });
		expect(second.status).toBe(409);
		expect(await errorCode(second)).toBe("METAL_ORDER_WAITING");
		// Six at once from a fresh player: exactly one order exists afterwards.
		const v = await makeUser();
		const burst = await Promise.all(
			Array.from({ length: 6 }, () => place(v, { refined: 2, want: "gems" }))
		);
		expect(burst.filter((r) => r.status === 200)).toHaveLength(1);
		expect(
			await ExchangeOrderModel.countDocuments({
				status: "awaiting_trade",
				userId: v,
			})
		).toBe(1);
	});

	test("validates the amount, the package and the caller", async () => {
		const u = await makeUser();
		expect((await place(u, { refined: 0, want: "gems" })).status).toBe(400);
		expect((await place(u, { refined: 1.5, want: "gems" })).status).toBe(400);
		expect((await place(u, { refined: 100_000, want: "gems" })).status).toBe(
			400
		);
		const pack = await place(u, { refined: 4, want: "credits" });
		expect(pack.status).toBe(400);
		expect(await errorCode(pack)).toBe("INVALID_PACKAGE");
		expect((await place(u, { refined: 1, want: "keys" })).status).toBe(400);
		const anon = await call("POST", "/exchange/metal", {
			body: { refined: 1, want: "gems" },
		});
		expect(anon.status).toBe(401);
		const noKey = await place(u, { refined: 1, want: "gems" }, null);
		expect(noKey.status).toBe(400);
		expect(await ExchangeOrderModel.countDocuments({ userId: u })).toBe(0);
	});

	test("needs a saved trade URL", async () => {
		const u = await makeUser({}, { tradeUrl: "" });
		const refused = await place(u, { refined: 1, want: "gems" });
		expect(refused.status).toBe(400);
		expect(await errorCode(refused)).toBe("TRADE_URL_REQUIRED");
		expect(await ExchangeOrderModel.countDocuments({ userId: u })).toBe(0);
	});

	test("the player can cancel their own waiting order, nobody else's", async () => {
		const [u, other] = [await makeUser(), await makeUser()];
		const order = await orderOf(await place(u, { refined: 2, want: "gems" }));
		const foreign = await call("POST", `/exchange/metal/${order.id}/cancel`, {
			as: other,
		});
		expect(foreign.status).toBe(404);
		const cancel = await call("POST", `/exchange/metal/${order.id}/cancel`, {
			as: u,
		});
		expect(cancel.status).toBe(200);
		expect(await orderOf(cancel)).toMatchObject({ state: "closed" });
		expect((await profileOf(u))?.gems).toBe(0);
		// Pressed again (another tab, a lost answer): it is cancelled, no error.
		const again = await call("POST", `/exchange/metal/${order.id}/cancel`, {
			as: u,
		});
		expect(again.status).toBe(200);
		expect(await orderOf(again)).toMatchObject({
			id: order.id,
			state: "closed",
		});
		// A new order can be placed now.
		expect((await place(u, { refined: 1, want: "gems" })).status).toBe(200);
	});
});

describe("staff: confirm and reject", () => {
	const confirm = (id: string, as: Oid, role: "user" | "admin" | "root") =>
		call("POST", `/admin/metal-orders/${id}/confirm`, { as, role });
	const reject = (
		id: string,
		as: Oid,
		role: "user" | "mod" | "admin" | "root",
		body: unknown = { reason: "No trade from this account arrived" }
	) => call("POST", `/admin/metal-orders/${id}/reject`, { as, body, role });

	test("role matrix: list admin, confirm root, reject admin", async () => {
		const [u, staff] = [await makeUser(), await makeUser()];
		const order = await orderOf(await place(u, { refined: 1, want: "gems" }));
		expect((await call("GET", "/admin/metal-orders")).status).toBe(401);
		for (const role of ["user", "mod"] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: two roles, a few requests each
			const list = await call("GET", "/admin/metal-orders", {
				as: staff,
				role,
			});
			expect(list.status).toBe(403);
			expect((await reject(order.id, staff, role)).status).toBe(403);
		}
		expect((await confirm(order.id, staff, "user")).status).toBe(403);
		expect((await confirm(order.id, staff, "admin")).status).toBe(403);
		const list = await call("GET", "/admin/metal-orders", {
			as: staff,
			role: "admin",
		});
		expect(list.status).toBe(200);
		const rows = (await json<{ items: { id: string }[] }>(list)).items;
		expect(rows.map((r) => r.id)).toContain(order.id);
		// Nothing was credited by any of the refused calls.
		expect((await profileOf(u))?.gems).toBe(0);
	});

	test("confirming credits once, also when confirmed twice at the same time", async () => {
		const [u, root] = [await makeUser({ gems: 10 }), await makeUser()];
		const order = await orderOf(await place(u, { refined: 4, want: "gems" }));
		const results = await Promise.all(
			Array.from({ length: 4 }, () => confirm(order.id, root, "root"))
		);
		expect(results.filter((r) => r.status === 200)).toHaveLength(1);
		for (const r of results.filter((x) => x.status !== 200)) {
			expect([404, 409, 503]).toContain(r.status);
		}
		const gems = 4 * BUY_GEMS_PER_REFINED;
		expect((await profileOf(u))?.gems).toBe(10 + gems);
		const ledger = await LedgerEntryModel.find({ userId: u }).lean();
		expect(ledger).toHaveLength(1);
		expect(ledger[0]).toMatchObject({
			delta: gems,
			reason: "exchange.buy",
			refId: order.id,
			refType: "ExchangeOrder",
		});
		const again = await confirm(order.id, root, "root");
		expect(again.status).toBe(404);
		expect(await errorCode(again)).toBe("NO_WAITING_ORDER");
		expect((await profileOf(u))?.gems).toBe(10 + gems);
		const stored = await ExchangeOrderModel.findById(order.id).lean();
		expect(stored?.status).toBe("delivered");
		expect(String(stored?.handledById)).toBe(String(root));
		const logs = await ServerLogModel.find({ actorId: root }).lean();
		expect(logs.some((l) => l.message.includes("confirmed metal order"))).toBe(
			true
		);
	});

	test("a credits package is credited in cents", async () => {
		const [u, root] = [await makeUser(), await makeUser()];
		const order = await orderOf(
			await place(u, { refined: 30, want: "credits" })
		);
		expect((await confirm(order.id, root, "root")).status).toBe(200);
		expect((await profileOf(u))?.credits).toBe(818_000);
		const [row] = await LedgerEntryModel.find({ userId: u }).lean();
		expect(row?.reason).toBe("exchange.buy-credits");
	});

	test("rejecting needs a reason, credits nothing and is logged", async () => {
		const [u, admin, root] = [
			await makeUser(),
			await makeUser(),
			await makeUser(),
		];
		const order = await orderOf(await place(u, { refined: 2, want: "gems" }));
		expect((await reject(order.id, admin, "admin", {})).status).toBe(400);
		const res = await reject(order.id, admin, "admin");
		expect(res.status).toBe(200);
		const closed = await orderOf(res);
		expect(closed.state).toBe("closed");
		expect(closed.note).toContain("No trade from this account arrived");
		expect((await profileOf(u))?.gems).toBe(0);
		expect(await ledgerCount(u)).toBe(0);
		// A rejected order can not be confirmed afterwards.
		expect((await confirm(order.id, root, "root")).status).toBe(404);
		expect((await profileOf(u))?.gems).toBe(0);
		const logs = await ServerLogModel.find({ actorId: admin }).lean();
		expect(logs.some((l) => l.message.includes("rejected metal order"))).toBe(
			true
		);
		// A made-up id is a clean 404 for staff.
		const ghost = await confirm("0123456789abcdef01234567", root, "root");
		expect(ghost.status).toBe(404);
	});
});

describe("expiry", () => {
	test("an order nobody confirmed closes after 48 hours and credits nothing", async () => {
		const [u, root] = [await makeUser(), await makeUser()];
		const order = await orderOf(await place(u, { refined: 1, want: "gems" }));
		const HOUR = 3_600_000;
		// Scoped to this player: earlier tests left waiting orders of others.
		const sweep = (at: Date) => expireMetalOrders(at, { userId: u });
		// Not yet due.
		expect(await sweep(new Date(Date.now() + 47 * HOUR))).toBe(0);
		const later = new Date(Date.now() + 49 * HOUR);
		expect(await sweep(later)).toBe(1);
		expect(await sweep(later)).toBe(0);
		// The job's sweep of everyone leaves nothing waiting past its time.
		await expireMetalOrders(later);
		expect(
			await ExchangeOrderModel.countDocuments({ status: "awaiting_trade" })
		).toBe(0);
		const stored = await ExchangeOrderModel.findById(order.id).lean();
		expect(stored?.status).toBe("failed");
		expect(stored?.note).toContain("Expired");
		const confirmed = await call(
			"POST",
			`/admin/metal-orders/${order.id}/confirm`,
			{ as: root, role: "root" }
		);
		expect(confirmed.status).toBe(404);
		expect((await profileOf(u))?.gems).toBe(0);
		expect(await ledgerCount(u)).toBe(0);
		// Closed by the site, not by the player: a cancel does not claim it.
		const cancel = await call("POST", `/exchange/metal/${order.id}/cancel`, {
			as: u,
		});
		expect(cancel.status).toBe(404);
	});

	test("an order never closes without the player being told", async () => {
		const u = await makeUser();
		const order = await orderOf(await place(u, { refined: 1, want: "gems" }));
		const later = new Date(Date.now() + 49 * 3_600_000);
		const sweep = () => expireMetalOrders(later, { userId: u });
		const broken = failOnce(NotificationModel);
		try {
			await expect(sweep()).rejects.toThrow("connection lost");
		} finally {
			broken.mockRestore();
		}
		expect((await ExchangeOrderModel.findById(order.id).lean())?.status).toBe(
			"awaiting_trade"
		);
		expect(await sweep()).toBe(1);
		expect(await sweep()).toBe(0);
		expect(
			await NotificationModel.countDocuments({
				recipientId: u,
				type: "exchange.metal.expired",
			})
		).toBe(1);
	});

	test("a retry still places the order when only the overdue one was closed", async () => {
		const u = await makeUser();
		const old = await orderOf(await place(u, { refined: 1, want: "gems" }));
		await ExchangeOrderModel.updateOne(
			{ _id: old.id },
			{ $set: { date: new Date(Date.now() - 50 * 3_600_000) } }
		);
		const key = crypto.randomUUID();
		const broken = failOnce(ExchangeOrderModel);
		try {
			const lost = await place(u, { refined: 2, want: "gems" }, key);
			expect(lost.status).toBe(500);
		} finally {
			broken.mockRestore();
		}
		const retry = await place(u, { refined: 2, want: "gems" }, key);
		expect(retry.status).toBe(200);
		expect((await orderOf(retry)).state).toBe("waiting");
	});

	test("an overdue order does not block a new one", async () => {
		const u = await makeUser();
		const order = await orderOf(await place(u, { refined: 1, want: "gems" }));
		await ExchangeOrderModel.updateOne(
			{ _id: order.id },
			{ $set: { date: new Date(Date.now() - 50 * 3_600_000) } }
		);
		const desk = await json<MetalDesk>(
			await call("GET", "/exchange/metal", { as: u })
		);
		expect(desk.order).toBeNull();
		const next = await place(u, { refined: 2, want: "gems" });
		expect(next.status).toBe(200);
		expect((await ExchangeOrderModel.findById(order.id).lean())?.status).toBe(
			"failed"
		);
	});
});
