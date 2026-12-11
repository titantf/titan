// Integration of the offer processor with a fake Steam (TradeOfferManager
// behaviour) and a fake backend that mirrors the server's rules:
// accept → Complete exchange → fulfil retry → reconciliation → verification.
import { describe, expect, test } from "bun:test";

import { OfferProcessor } from "../src/processor";
import { OfferState, TradeStatus } from "../src/validator";
import {
	CODE,
	captureLogger,
	FakeBackend,
	FakeSteam,
	key,
	keys,
	OTHER,
	offer,
} from "./fixtures";

function setup(opts: { now?: () => number; policy?: "decline" | "hold" } = {}) {
	const backend = new FakeBackend();
	const steam = new FakeSteam();
	const { lines, logger } = captureLogger();
	const alerts: { event: string; fields: Record<string, unknown> }[] = [];
	const processor = new OfferProcessor({
		acceptWaitMs: 10_000,
		alert: (event, fields) => alerts.push({ event, fields }),
		backend,
		escrowPolicy: opts.policy ?? "decline",
		logger,
		...(opts.now ? { now: opts.now } : {}),
		retryBaseMs: 1,
		retryMaxMs: 5,
		sleep: () => Promise.resolve(),
		steam,
	});
	const audits = (event: string) =>
		lines.filter((l) => l.audit === true && l.event === event);
	return { alerts, audits, backend, lines, processor, steam };
}

describe("offer processor", () => {
	test("valid offer: claim → accept → Complete exchange → fulfil (with transient backend failures)", async () => {
		const { audits, backend, processor, steam } = setup();
		const order = backend.addOrder();
		backend.fulfilFailures = 2;
		steam.settleDelayPolls = 2;
		steam.exchangeDelayPolls = 2;
		const o = steam.add(offer());

		expect(await processor.handle(o)).toBe("fulfilled");
		expect(backend.callsOf("claim")).toHaveLength(1);
		expect(steam.callsOf("accept")).toHaveLength(1);
		expect(steam.callsOf("decline")).toHaveLength(0);
		expect(backend.callsOf("fulfil")).toHaveLength(3);
		expect(backend.fulfilled).toHaveLength(1);
		// post-trade asset ids + the Complete trade are reported
		expect(backend.fulfilled[0]).toMatchObject({
			keys: o.itemsToReceive.map((i) => `9${i.assetid}`),
			tradeId: `7${o.id}`,
			tradeStatus: TradeStatus.Complete,
		});
		expect(backend.orders.get(order.id)?.status).toBe("fulfilled");
		expect(audits("offer.fulfilled")).toHaveLength(1);
	});

	test("duplicate deliveries (newOffer + poll sweep) process an offer once", async () => {
		const { backend, processor, steam } = setup();
		backend.addOrder();
		const o = steam.add(offer());
		await Promise.all([
			processor.handle(o),
			processor.handle(o),
			processor.sweep([o]),
		]);
		await processor.handle(o);
		expect(steam.callsOf("accept")).toHaveLength(1);
		expect(backend.fulfilled).toHaveLength(1);
	});

	test("invalid offers are recorded at the backend (with the order to notify), then declined on Steam", async () => {
		const { audits, backend, processor, steam } = setup();
		const order = backend.addOrder();
		const cases = [
			offer({ itemsToGive: [key()] }),
			offer({ itemsToReceive: keys(3) }),
			offer({ message: "no code" }),
			offer({ partner: OTHER }),
			offer({
				itemsToReceive: [key(), key({ market_hash_name: "Refined Metal" })],
			}),
		];
		for (const o of cases) {
			steam.add(o);
			// biome-ignore lint/performance/noAwaitInLoops: sequential cases
			expect(await processor.handle(o)).toBe("declined");
		}
		expect(backend.declines.map((d) => d.reason)).toEqual([
			"GIVES_ITEMS",
			"WRONG_COUNT",
			"MISSING_CODE",
			"PARTNER_MISMATCH",
			"INVALID_ITEM",
		]);
		// the payer can be told: matched → orderId, structural decline → the code
		expect(backend.declines[0]?.code).toBe(CODE);
		expect(backend.declines[1]?.orderId).toBe(order.id);
		expect(backend.declines[4]?.code).toBe(CODE);
		expect(steam.callsOf("decline")).toHaveLength(5);
		expect(steam.callsOf("accept")).toHaveLength(0);
		expect(backend.callsOf("claim")).toHaveLength(0);
		expect(audits("offer.declined")).toHaveLength(5);
	});

	test("offers for expired/cancelled/paid orders are declined with the order id and the precise reason", async () => {
		const { backend, processor, steam } = setup();
		const now = Date.now();
		const expired = backend.addOrder({
			code: "HYPE-2222-2222",
			expiresAt: now - 10 * 60_000,
		});
		const cancelled = backend.addOrder({
			code: "HYPE-3333-3333",
			status: "cancelled",
		});
		const paid = backend.addOrder({
			code: "HYPE-4444-4444",
			status: "fulfilled",
		});
		for (const o of [expired, cancelled, paid]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential cases
			await processor.handle(steam.add(offer({ message: o.code })));
		}
		expect(backend.declines.map((d) => [d.reason, d.orderId])).toEqual([
			["ORDER_EXPIRED", expired.id],
			["ORDER_CANCELLED", cancelled.id],
			["ORDER_ALREADY_PAID", paid.id],
		]);
		expect(steam.callsOf("accept")).toHaveLength(0);
	});

	test("escrow → decline by default", async () => {
		const { backend, processor, steam } = setup();
		backend.addOrder();
		const a = steam.add(offer());
		steam.escrow.set(a.id, { me: 0, them: 15 });
		expect(await processor.handle(a)).toBe("declined");
		expect(backend.declines[0]?.reason).toBe("ESCROW");
		expect(backend.declines[0]?.orderId).toBeDefined();
	});

	test("an offer declined earlier is never accepted after a restart", async () => {
		const { backend, processor, steam } = setup();
		backend.addOrder();
		const o = steam.add(offer());
		backend.records.set(o.id, {
			orderId: null,
			reason: "WRONG_COUNT",
			state: "declined",
			tradeOfferId: o.id,
		});
		expect(await processor.handle(o)).toBe("declined");
		expect(steam.callsOf("decline")).toHaveLength(1);
		expect(backend.callsOf("claim")).toHaveLength(0);
	});

	test("accept errors but the trade went through → still fulfilled", async () => {
		const { backend, processor, steam } = setup();
		backend.addOrder();
		steam.acceptMode = "error-but-accepted";
		const o = steam.add(offer());
		expect(await processor.handle(o)).toBe("fulfilled");
		expect(backend.fulfilled).toHaveLength(1);
	});

	test("trade fails on Steam after accept → order released", async () => {
		const { backend, processor, steam } = setup();
		const order = backend.addOrder();
		steam.acceptMode = "steam-declines";
		const o = steam.add(offer());
		expect(await processor.handle(o)).toBe("released");
		expect(backend.callsOf("release")).toHaveLength(1);
		expect(backend.orders.get(order.id)?.status).toBe("pending");
		expect(backend.fulfilled).toHaveLength(0);
	});

	test("backend down for longer than the retry budget → reconciliation fulfils later", async () => {
		const { backend, processor, steam } = setup();
		const order = backend.addOrder();
		backend.fulfilFailures = 100;
		const o = steam.add(offer());
		expect(await processor.handle(o)).toBe("pending");
		expect(backend.orders.get(order.id)?.status).toBe("accepted");
		expect(steam.offers.get(o.id)?.state).toBe(OfferState.Accepted);

		backend.fulfilFailures = 0;
		await processor.reconcile();
		expect(backend.fulfilled).toHaveLength(1);
		expect(backend.orders.get(order.id)?.status).toBe("fulfilled");
		expect(steam.callsOf("accept")).toHaveLength(1);
	});

	test("startup reconciliation: claimed-but-not-accepted offer is accepted and fulfilled", async () => {
		const { backend, processor, steam } = setup();
		const o = steam.add(offer());
		const order = backend.addOrder({ status: "accepted", tradeOfferId: o.id });
		backend.records.set(o.id, {
			orderId: order.id,
			reason: "",
			state: "claimed",
			tradeOfferId: o.id,
		});
		await processor.reconcile();
		expect(steam.callsOf("accept")).toHaveLength(1);
		expect(backend.fulfilled).toHaveLength(1);
		expect(backend.callsOf("claim")).toHaveLength(0);
	});

	test("startup reconciliation: offer cancelled on Steam → order released", async () => {
		const { backend, processor, steam } = setup();
		const o = steam.add(offer({ state: OfferState.Canceled }));
		const order = backend.addOrder({ status: "accepted", tradeOfferId: o.id });
		await processor.reconcile();
		expect(backend.callsOf("release")).toHaveLength(1);
		expect(backend.orders.get(order.id)?.status).toBe("pending");
	});

	test("stop() refuses new offers", async () => {
		const { backend, processor, steam } = setup();
		backend.addOrder();
		await processor.stop(10);
		expect(await processor.handle(steam.add(offer()))).toBe("ignored");
		expect(backend.calls).toHaveLength(0);
	});
});

describe("trade completion (offer-1)", () => {
	test("Accepted offer whose trade fails / rolls back is released, never fulfilled", async () => {
		for (const status of [
			TradeStatus.Failed,
			TradeStatus.RollbackFailed,
			TradeStatus.RollbackAbandoned,
			TradeStatus.EscrowRollback,
			TradeStatus.FullSupportRollback,
		]) {
			const { backend, processor, steam } = setup();
			const order = backend.addOrder();
			steam.finalTradeStatus = status;
			// biome-ignore lint/performance/noAwaitInLoops: sequential cases
			expect(await processor.handle(steam.add(offer()))).toBe("released");
			expect(backend.fulfilled).toHaveLength(0);
			expect(backend.orders.get(order.id)?.status).toBe("pending");
		}
	});

	test("trade still committing at the deadline → pending (no fallback to the offer's asset ids), fulfilled by reconcile once Complete", async () => {
		const { backend, processor, steam } = setup();
		const order = backend.addOrder();
		steam.exchangeErrors = 1000; // "Data temporarily unavailable"
		const o = steam.add(offer());
		const processorWithDeadline = new OfferProcessor({
			acceptWaitMs: 0,
			backend,
			escrowPolicy: "decline",
			logger: captureLogger().logger,
			retryBaseMs: 1,
			sleep: () => Promise.resolve(),
			steam,
		});
		expect(await processorWithDeadline.handle(o)).toBe("pending");
		expect(backend.callsOf("fulfil")).toHaveLength(0);
		expect(backend.orders.get(order.id)?.status).toBe("accepted");

		steam.exchangeErrors = 0;
		steam.exchangeDelayPolls = 1; // Init on the first read
		await processor.reconcile();
		expect(backend.fulfilled).toHaveLength(0);
		await processor.reconcile();
		expect(backend.fulfilled).toHaveLength(1);
		expect(backend.fulfilled[0]?.keys).toEqual(
			o.itemsToReceive.map((i) => `9${i.assetid}`)
		);
	});

	test("received items that are not exactly the required keys → no fulfil, alert", async () => {
		const { alerts, backend, processor, steam } = setup();
		backend.addOrder();
		const o = steam.add(offer());
		steam.received.set(o.id, [
			key({ assetid: "91" }),
			key({ assetid: "92", craftable: false }),
		]);
		expect(await processor.handle(o)).toBe("error");
		expect(backend.callsOf("fulfil")).toHaveLength(0);
		expect(alerts.map((a) => a.event)).toContain("offer.receipt_mismatch");
	});
});

describe("post-fulfil verification (offer-2)", () => {
	test("a Steam rollback after fulfilment is reported and alerted", async () => {
		const { alerts, backend, processor, steam } = setup();
		backend.addOrder();
		const o = steam.add(offer());
		expect(await processor.handle(o)).toBe("fulfilled");

		await processor.verifyPayments();
		expect(backend.callsOf("verifyPayment")).toHaveLength(1);
		expect(alerts).toHaveLength(0);

		steam.tradeStatus.set(o.id, TradeStatus.FullSupportRollback);
		await processor.verifyPayments();
		expect(backend.payments.get(o.id)?.reversed).toBe(true);
		expect(alerts.map((a) => a.event)).toEqual(["payment.reversed"]);
	});
});

describe("held offers (offer-4)", () => {
	test("hold holds the order; a second offer is declined; staff acceptance is fulfilled only once Complete", async () => {
		const { alerts, backend, processor, steam } = setup({ policy: "hold" });
		const order = backend.addOrder();
		const held = steam.add(offer());
		steam.escrow.set(held.id, { me: 0, them: 15 });
		expect(await processor.handle(held)).toBe("held");
		expect(steam.callsOf("decline")).toHaveLength(0);
		expect(steam.callsOf("accept")).toHaveLength(0);
		expect(backend.orders.get(order.id)).toMatchObject({
			status: "held",
			tradeOfferId: held.id,
		});
		expect(alerts.map((a) => a.event)).toContain("offer.held");

		// the user sends the keys again: refused, never a second payment
		const again = steam.add(offer());
		expect(await processor.handle(again)).toBe("declined");
		expect(backend.declines.at(-1)?.reason).toBe("ORDER_HELD");

		// reconcile never accepts a held offer by itself
		await processor.reconcile();
		expect(steam.callsOf("accept")).toHaveLength(0);
		expect(backend.fulfilled).toHaveLength(0);

		// staff accept it on Steam; the trade is still in escrow, then completes
		steam.staffAccept(held.id);
		steam.tradeStatus.set(held.id, TradeStatus.InEscrow);
		await processor.reconcile();
		expect(backend.fulfilled).toHaveLength(0);
		steam.tradeStatus.set(held.id, TradeStatus.Complete);
		await processor.reconcile();
		expect(backend.fulfilled).toHaveLength(1);
		expect(backend.orders.get(order.id)?.status).toBe("fulfilled");
	});

	test("hold the backend refuses → declined on Steam; hold not recorded → retried later", async () => {
		const refused = setup({ policy: "hold" });
		refused.backend.addOrder();
		refused.backend.refuseHolds = true;
		const o = refused.steam.add(offer());
		refused.steam.escrow.set(o.id, { me: 0, them: 3 });
		expect(await refused.processor.handle(o)).toBe("declined");
		expect(refused.steam.callsOf("decline")).toHaveLength(1);

		const down = setup({ policy: "hold" });
		down.backend.addOrder();
		down.backend.declineFailures = 10;
		const h = down.steam.add(offer());
		down.steam.escrow.set(h.id, { me: 0, them: 3 });
		expect(await down.processor.handle(h)).toBe("retry");
		expect(down.steam.callsOf("decline")).toHaveLength(0);
	});
});

describe("descriptions (offer-5)", () => {
	test("non-TF2 items are declined at once; missing descriptions are retried, then declined", async () => {
		let now = Date.now();
		const { backend, processor, steam } = setup({ now: () => now });
		backend.addOrder();
		const foreign = steam.add(
			offer({
				itemsToReceive: [
					key(),
					key({ appid: 753, contextid: "6", market_hash_name: undefined }),
				],
			})
		);
		expect(await processor.handle(foreign)).toBe("declined");
		expect(backend.declines.at(-1)?.reason).toBe("INVALID_ITEM");

		const missing = steam.add(
			offer({
				createdAt: now,
				itemsToReceive: [key(), key({ market_hash_name: undefined })],
			})
		);
		expect(await processor.handle(missing)).toBe("retry");
		now += 31 * 60_000;
		expect(await processor.handle(missing)).toBe("declined");
		expect(backend.declines.at(-1)?.reason).toBe("DESCRIPTIONS_UNAVAILABLE");
	});
});

describe("no identity_secret (secrets-ops)", () => {
	test("Steam asking for a confirmation is never confirmed: offer cancelled, order released, alert", async () => {
		const { alerts, backend, processor, steam } = setup();
		const order = backend.addOrder();
		steam.acceptMode = "pending";
		const o = steam.add(offer());
		expect(await processor.handle(o)).toBe("released");
		expect("confirm" in steam).toBe(false);
		expect(steam.callsOf("decline")).toHaveLength(1);
		expect(backend.callsOf("release")[0]?.args).toMatchObject({
			reason: "CONFIRMATION_REQUIRED",
		});
		expect(backend.orders.get(order.id)?.status).toBe("pending");
		expect(alerts.map((a) => a.event)).toContain("offer.confirmation_required");
	});
});
