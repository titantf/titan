// The item ledger routes (here with ITEMS_HISTORY_ENABLED on): the player's own
// GET /api/commerce/ledger/items (signed in, own entries only, filters,
// paging, private counterparts masked) and the staff view of any player at
// GET /api/admin/ledger/:id/items (admin and up, names and reference ids).
// With the flag unset the own route answers the same: ./ledger-items-open.routes.test.ts.
import { describe, expect, test } from "bun:test";

import type { ItemLedgerRow } from "@hype/contracts/item-ledger";
import type { CursorPage } from "@hype/contracts/pagination";
import { Hono } from "hono";

import { setupTestDb, testDbUrl } from "../../services/commerce/test-helpers";

process.env.DATABASE_URL = testDbUrl("ledger-items");
process.env.JOBS_ENABLED = "false";
process.env.ITEMS_HISTORY_ENABLED = "true";
const { call, errorCode, json } = await import("./hub-test-app");
const { onError } = await import("../../lib/http");
const { ledgerAdminRoutes } = await import("../admin/ledger");
const { itemLedgerResponse } = await import("./ledger-schemas");
const { acceptOffer } = await import("../../services/market/trades");
const { actor, giveCopy, makePlayer, makeStoreItem, sendTrade } = await import(
	"../../services/inventory/history-test-helpers"
);

setupTestDb("ledger-items");

/** The staff routes behind the same session stand-in as ./hub-test-app.ts. */
const admin = new Hono<import("../../lib/http").AppEnv>();
admin.use(async (c, next) => {
	const id = c.req.header("x-test-user");
	c.set(
		"user",
		id
			? ({
					id,
					name: "staff",
					role: c.req.header("x-test-role") ?? "user",
				} as never)
			: null
	);
	await next();
});
admin.route("/api/admin", ledgerAdminRoutes);
admin.onError(onError);
const staffGet = (path: string, role: string) =>
	admin.request(`/api/admin${path}`, {
		headers: { "x-test-role": role, "x-test-user": "0123456789abcdef01234567" },
	});

type Page = CursorPage<ItemLedgerRow>;

/** Ann finds two hats and trades one to a private player. */
async function seed() {
	const ann = await makePlayer("ann");
	const hidden = await makePlayer("hidden", { privateProfile: true });
	const hat = await makeStoreItem();
	const kept = await giveCopy(ann, hat._id);
	const traded = await giveCopy(ann, hat._id);
	const offerId = await sendTrade(ann, hidden, [traded.id]);
	await acceptOffer(actor(hidden), offerId);
	return { ann, hidden, kept, offerId, traded };
}

describe("GET /api/commerce/ledger/items", () => {
	test("signed out is 401", async () => {
		const res = await call("GET", "/ledger/items");
		expect(res.status).toBe(401);
	});

	test("the caller's own entries, newest first, in the documented shape", async () => {
		const { ann, hidden, offerId, traded } = await seed();
		const res = await call("GET", "/ledger/items", { as: ann.userId });
		expect(res.status).toBe(200);
		const body = await json<Page>(res);
		expect(itemLedgerResponse.safeParse(body).success).toBe(true);
		expect(body.items.map((r) => `${r.event} ${r.direction}`)).toEqual([
			"traded out",
			"created in",
			"created in",
		]);
		const [move] = body.items;
		expect(move).toMatchObject({
			group: "trades",
			serial: traded.serial,
			staff: null,
			to: { name: "A private player", private: true },
			tradeId: offerId,
		});

		// The private player sees their own side under their own name.
		const theirs = await json<Page>(
			await call("GET", "/ledger/items", { as: hidden.userId })
		);
		expect(theirs.items.map((r) => `${r.event} ${r.direction}`)).toEqual([
			"traded in",
		]);
		expect(theirs.items[0]?.to?.name).toBe("hidden");
	});

	test("kind, dates, paging and bad input", async () => {
		const { ann } = await seed();
		const trades = await json<Page>(
			await call("GET", "/ledger/items?kind=trades", { as: ann.userId })
		);
		expect(trades.items.map((r) => r.event)).toEqual(["traded"]);

		const first = await json<Page>(
			await call("GET", "/ledger/items?limit=2", { as: ann.userId })
		);
		expect(first.items).toHaveLength(2);
		expect(first.nextCursor).toBeTruthy();
		const second = await json<Page>(
			await call(
				"GET",
				`/ledger/items?limit=2&cursor=${encodeURIComponent(first.nextCursor ?? "")}`,
				{ as: ann.userId }
			)
		);
		expect(second.items).toHaveLength(1);
		expect(second.nextCursor).toBeNull();

		const range = await call(
			"GET",
			"/ledger/items?from=2026-12-02T00:00:00.000Z&to=2026-12-01T00:00:00.000Z",
			{ as: ann.userId }
		);
		expect(range.status).toBe(400);
		expect(await errorCode(range)).toBe("INVALID_RANGE");
		// The currency ledger's exchange group holds no item moves.
		const exchange = await call("GET", "/ledger/items?kind=exchange", {
			as: ann.userId,
		});
		expect(exchange.status).toBe(400);
	});
});

describe("GET /api/admin/ledger/:id/items", () => {
	test("admin and up only", async () => {
		const { ann } = await seed();
		const denied = await Promise.all(
			["user", "mod"].map((role) =>
				staffGet(`/ledger/${ann.userId}/items`, role)
			)
		);
		expect(denied.map((res) => res.status)).toEqual([403, 403]);
		const bad = await staffGet("/ledger/not-an-id/items", "admin");
		expect(bad.status).toBe(400);
	});

	test("staff see the private player's name and the reference ids", async () => {
		const { ann, offerId } = await seed();
		const res = await staffGet(`/ledger/${ann.userId}/items`, "admin");
		expect(res.status).toBe(200);
		const body = await json<Page>(res);
		expect(body.items).toHaveLength(3);
		expect(body.items[0]).toMatchObject({
			staff: { refId: offerId, refType: "TradeOffer" },
			to: { name: "hidden", private: true },
			tradeId: offerId,
		});
	});
});
