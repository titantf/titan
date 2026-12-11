// HTTP-level checks of the Supply Store player routes: the Idempotency-Key
// on buy and cancel (a replay charges and refunds nothing), validation,
// ownership, and the public reads (the page and the Marketplace shelf).
import { describe, expect, test } from "bun:test";

import { IDEMPOTENT_REPLAY_HEADER } from "@hype/contracts/idempotency";
import type {
	SupplyBuyResult,
	SupplyCancelResult,
	SupplyOrders,
	SupplyPage,
} from "@hype/contracts/supply";
import { SupplyOfferModel, SupplyOrderModel } from "@hype/db";

import { makeOffer } from "../../services/commerce/supply/supply-fixtures";
import {
	errorCode,
	player,
	send,
	someId,
} from "../../services/commerce/supply/supply-http-harness";
import type { Oid } from "../../services/commerce/test-helpers";
import { profileOf, setupTestDb } from "../../services/commerce/test-helpers";

setupTestDb("supply-routes");

const body = { currency: "credits", price: 500 };
const stockOf = async (offerId: string) =>
	(await SupplyOfferModel.findById(offerId).lean())?.stockRemaining;

describe("POST /supply/offers/:id/buy", () => {
	test("needs a session, an Idempotency-Key and a valid body", async () => {
		const offerId = await makeOffer();
		const u = await player(1000);
		const path = `/supply/offers/${offerId}/buy`;
		expect((await send("POST", path, null, body)).status).toBe(401);
		const noKey = await send("POST", path, u, body, null);
		expect(noKey.status).toBe(400);
		expect(await errorCode(noKey)).toBe("IDEMPOTENCY_KEY_REQUIRED");
		for (const bad of [
			{ currency: "credits", price: 0 },
			{ currency: "credits", price: 1.5 },
			{ currency: "credits", price: -500 },
			{ currency: "luckycoins", price: 500 },
			{ currency: "credits", price: 500, recipientId: "nobody" },
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
			const res = await send("POST", path, u, bad);
			expect(res.status).toBe(400);
		}
		const missing = await send("POST", `/supply/offers/${someId}/buy`, u, body);
		expect(missing.status).toBe(404);
		expect(
			(await send("POST", "/supply/offers/nope/buy", u, body)).status
		).toBe(400);
		expect((await profileOf(u.id as Oid))?.credits).toBe(1000);
	});

	test("an exact replay returns the stored answer and charges once", async () => {
		const offerId = await makeOffer({ stock: 4 });
		const u = await player(1000);
		const path = `/supply/offers/${offerId}/buy`;
		const key = crypto.randomUUID();
		const first = await send("POST", path, u, body, key);
		expect(first.status).toBe(200);
		const second = await send("POST", path, u, body, key);
		expect(second.status).toBe(200);
		expect(second.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true");
		const a = (await first.json()) as SupplyBuyResult;
		expect(await second.json()).toEqual(a);
		expect(a.order.status).toBe("queued");
		expect(a.replayed).toBe(false);
		expect((await profileOf(u.id as Oid))?.credits).toBe(500);
		expect(await SupplyOrderModel.countDocuments({ buyerId: u.id })).toBe(1);
		expect(await stockOf(offerId)).toBe(3);
	});

	test("the same key with another price is refused", async () => {
		const offerId = await makeOffer();
		const u = await player(1000);
		const path = `/supply/offers/${offerId}/buy`;
		const key = crypto.randomUUID();
		expect((await send("POST", path, u, body, key)).status).toBe(200);
		const other = await send("POST", path, u, { ...body, price: 400 }, key);
		expect(other.status).toBe(409);
		expect((await profileOf(u.id as Oid))?.credits).toBe(500);
	});

	test("6 buys at once with credits for 2: two orders, never a negative balance", async () => {
		const offerId = await makeOffer({ stock: 10 });
		const u = await player(1000);
		const results = await Promise.all(
			Array.from({ length: 6 }, () =>
				send("POST", `/supply/offers/${offerId}/buy`, u, body)
			)
		);
		const ok = results.filter((r) => r.status === 200).length;
		expect(ok).toBeLessThanOrEqual(2);
		expect((await profileOf(u.id as Oid))?.credits).toBe(1000 - 500 * ok);
		expect(await SupplyOrderModel.countDocuments({ buyerId: u.id })).toBe(ok);
		expect(await stockOf(offerId)).toBe(10 - ok);
	});
});

describe("POST /supply/orders/:id/cancel", () => {
	test("replayed, repeated and by someone else", async () => {
		const offerId = await makeOffer({ stock: 4 });
		const u = await player(500);
		const bought = (await (
			await send("POST", `/supply/offers/${offerId}/buy`, u, body)
		).json()) as SupplyBuyResult;
		const path = `/supply/orders/${bought.order.id}/cancel`;
		expect((await send("POST", path, null, {})).status).toBe(401);
		expect((await send("POST", path, await player(), {})).status).toBe(404);
		expect((await send("POST", path, u, {}, null)).status).toBe(400);
		const key = crypto.randomUUID();
		const first = await send("POST", path, u, {}, key);
		expect(first.status).toBe(200);
		expect(((await first.json()) as SupplyCancelResult).refunded).toBe(500);
		const replay = await send("POST", path, u, {}, key);
		expect(replay.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true");
		const again = await send("POST", path, u, {});
		expect(((await again.json()) as SupplyCancelResult).refunded).toBe(0);
		expect((await profileOf(u.id as Oid))?.credits).toBe(500);
		expect(await stockOf(offerId)).toBe(4);
	});
});

describe("reads", () => {
	test("the page is public; deliveries on the way show only when signed in", async () => {
		const offerId = await makeOffer({ stock: 4 });
		const u = await player(500);
		await send("POST", `/supply/offers/${offerId}/buy`, u, body);
		const anon = (await (
			await send("GET", "/supply", null)
		).json()) as SupplyPage;
		expect(anon.waiting).toBeNull();
		expect(anon.offers.find((o) => o.id === offerId)?.bought).toBe(0);
		const mine = (await (await send("GET", "/supply", u)).json()) as SupplyPage;
		expect(mine.waiting?.count).toBe(1);
		expect(mine.waiting?.nextDeliverAt).toBeTruthy();
		expect(mine.offers.find((o) => o.id === offerId)).toMatchObject({
			bought: 1,
			stock: { remaining: 3, total: 4 },
		});
	});

	test("my orders: signed in only, own orders only, paged by cursor", async () => {
		const offerId = await makeOffer();
		const u = await player(1500);
		for (let n = 0; n < 3; n += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: three orders in order
			await send("POST", `/supply/offers/${offerId}/buy`, u, body);
		}
		expect((await send("GET", "/supply/orders", null)).status).toBe(401);
		const other = (await (
			await send("GET", "/supply/orders", await player())
		).json()) as SupplyOrders;
		expect(other.items).toEqual([]);
		const first = (await (
			await send("GET", "/supply/orders?limit=2", u)
		).json()) as SupplyOrders;
		expect(first.items).toHaveLength(2);
		expect(first.nextCursor).toBeTruthy();
		const rest = (await (
			await send("GET", `/supply/orders?limit=2&cursor=${first.nextCursor}`, u)
		).json()) as SupplyOrders;
		expect(rest.items).toHaveLength(1);
		expect(rest.nextCursor).toBeNull();
		const ids = [...first.items, ...rest.items].map((o) => o.id);
		expect(new Set(ids).size).toBe(3);
		const bad = await send("GET", "/supply/orders?cursor=nonsense", u);
		expect(bad.status).toBe(400);
	});

	test("?limited=1 lists only limited offers that can be bought now", async () => {
		const limited = await makeOffer({ stock: 2 });
		const timed = await makeOffer({ endsAt: new Date(Date.now() + 3_600_000) });
		const plain = await makeOffer();
		const soldOut = await makeOffer({ stock: 1 });
		await SupplyOfferModel.updateOne(
			{ _id: soldOut },
			{ $set: { soldOutAt: new Date(), stockRemaining: 0 } }
		);
		const upcoming = await makeOffer({
			startsAt: new Date(Date.now() + 3_600_000),
			stock: 2,
		});
		const res = await send("GET", "/supply?limited=1", null);
		expect(res.status).toBe(200);
		const ids = ((await res.json()) as SupplyPage).offers.map((o) => o.id);
		expect(ids).toContain(limited);
		expect(ids).toContain(timed);
		expect(ids).not.toContain(plain);
		expect(ids).not.toContain(soldOut);
		expect(ids).not.toContain(upcoming);
		// The full page still shows the sold out and the upcoming one.
		const all = (
			(await (await send("GET", "/supply", null)).json()) as SupplyPage
		).offers;
		expect(all.find((o) => o.id === soldOut)?.state).toBe("sold_out");
		expect(all.find((o) => o.id === upcoming)?.state).toBe("scheduled");
		expect(all.find((o) => o.id === plain)?.state).toBe("live");
	});
});
