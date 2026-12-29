// Donations run in the same bot as orders: an offer without a code goes to the
// backend, which says gift or no gift. A gift is recorded before it is accepted.
import { describe, expect, test } from "bun:test";

import { OfferProcessor } from "../src/processor";
import { OfferState, TradeStatus } from "../src/validator";
import { FakeBackend } from "./fake-backend";
import {
	CODE,
	captureLogger,
	FakeSteam,
	key,
	metal,
	OTHER,
	offer,
} from "./fixtures";

const hat = () => key({ market_hash_name: "Team Captain" });

function setup() {
	const backend = new FakeBackend();
	const steam = new FakeSteam();
	const { lines, logger } = captureLogger();
	const alerts: string[] = [];
	let now = Date.now();
	const start = () =>
		new OfferProcessor({
			acceptWaitMs: 10_000,
			alert: (event) => alerts.push(event),
			backend,
			escrowPolicy: "decline",
			logger,
			now: () => now,
			retryBaseMs: 1,
			retryMaxMs: 5,
			sleep: () => Promise.resolve(),
			steam,
		});
	return {
		advance: (ms: number) => {
			now += ms;
		},
		alerts,
		audits: (event: string) =>
			lines.filter((l) => l.audit === true && l.event === event),
		backend,
		processor: start(),
		restart: start,
		steam,
	};
}

describe("donations", () => {
	test("an offer that gives items and names no order is accepted and recorded for the sender", async () => {
		const { audits, backend, processor, steam } = setup();
		const o = steam.add(
			offer({
				itemsToReceive: [
					hat(),
					metal(),
					key(),
					key({ appid: 730, market_hash_name: "Glove Case" }),
				],
				message: "for the servers",
				partner: OTHER,
			})
		);
		expect(await processor.handle(o)).toBe("donated");
		expect(steam.callsOf("accept")).toHaveLength(1);
		expect(steam.callsOf("decline")).toHaveLength(0);
		expect(backend.callsOf("decideDonation")[0]?.args).toMatchObject({
			items: [
				{ kind: "other", name: "Team Captain" },
				{ kind: "refined" },
				{ kind: "keys" },
				{ kind: "other", name: "Glove Case" },
			],
			message: "for the servers",
			partner: OTHER,
			tradeOfferId: o.id,
		});
		expect(backend.callsOf("completeDonation")[0]?.args).toMatchObject({
			tradeId: `7${o.id}`,
			tradeStatus: TradeStatus.Complete,
		});
		expect(backend.donations.get(o.id)?.state).toBe("received");
		// a gift never pays for an order
		expect(backend.callsOf("claim")).toHaveLength(0);
		expect(backend.callsOf("fulfil")).toHaveLength(0);
		expect(audits("offer.donation_received")).toHaveLength(1);
	});

	test("the backend hears when the offer was made, not when the bot saw it", async () => {
		const { backend, processor, steam } = setup();
		const createdAt = Date.now() - 2 * 86_400_000;
		await processor.handle(steam.add(offer({ createdAt, message: "" })));
		expect(backend.callsOf("decideDonation")[0]?.args).toMatchObject({
			sentAt: new Date(createdAt).toISOString(),
		});
	});

	test("an offer the backend calls a failed order is declined with that reason", async () => {
		const { backend, processor, steam } = setup();
		backend.donationRefusal = "MISSING_CODE";
		const o = steam.add(offer({ message: "" }));
		expect(await processor.handle(o)).toBe("declined");
		expect(steam.callsOf("accept")).toHaveLength(0);
		expect(steam.offers.get(o.id)?.state).toBe(OfferState.Declined);
		expect(backend.declines[0]).toMatchObject({
			partner: o.partner,
			reason: "MISSING_CODE",
			tradeOfferId: o.id,
		});
	});

	test("an offer with a code is never a donation, even when the code is wrong", async () => {
		const { backend, processor, steam } = setup();
		const o = steam.add(offer({ message: CODE }));
		expect(await processor.handle(o)).toBe("declined");
		expect(backend.declines[0]?.reason).toBe("ORDER_NOT_FOUND");
		expect(backend.callsOf("decideDonation")).toHaveLength(0);
	});

	test("an offer that asks for a bot item is declined, whatever it gives", async () => {
		const { backend, processor, steam } = setup();
		const o = steam.add(offer({ itemsToGive: [key()], message: "" }));
		expect(await processor.handle(o)).toBe("declined");
		expect(steam.callsOf("accept")).toHaveLength(0);
		expect(backend.callsOf("decideDonation")).toHaveLength(0);
		expect(backend.declines[0]?.reason).toBe("GIVES_ITEMS");
	});

	test("Steam reports an error but the accept went through: still recorded", async () => {
		const { backend, processor, steam } = setup();
		steam.acceptMode = "error-but-accepted";
		const o = steam.add(offer({ message: "" }));
		expect(await processor.handle(o)).toBe("donated");
		expect(backend.donations.get(o.id)?.state).toBe("received");
	});

	test("a confirmation request is never confirmed: alert, decline, released", async () => {
		const { alerts, backend, processor, steam } = setup();
		steam.acceptMode = "pending";
		const o = steam.add(offer({ message: "" }));
		expect(await processor.handle(o)).toBe("released");
		expect(alerts).toEqual(["offer.donation_needs_confirmation"]);
		expect(steam.callsOf("decline")).toHaveLength(1);
		expect(backend.donations.get(o.id)?.state).toBe("released");
	});

	test("a trade that fails on Steam releases the gift", async () => {
		const { backend, processor, steam } = setup();
		steam.finalTradeStatus = TradeStatus.Failed;
		const o = steam.add(offer({ message: "" }));
		expect(await processor.handle(o)).toBe("released");
		expect(backend.donations.get(o.id)?.state).toBe("released");
		expect(backend.callsOf("completeDonation")).toHaveLength(0);
	});
});

describe("donations after a restart or an outage", () => {
	test("recorded but not accepted: the next bot accepts it once", async () => {
		const { backend, restart, steam } = setup();
		const o = steam.add(offer({ message: "" }));
		await backend.decideDonation({
			items: [],
			message: "",
			partner: o.partner,
			tradeOfferId: o.id,
		});
		await restart().reconcile();
		expect(steam.callsOf("accept")).toHaveLength(1);
		expect(backend.donations.get(o.id)?.state).toBe("received");
	});

	test("accepted while the backend was down: recorded later, never twice", async () => {
		const { backend, processor, restart, steam } = setup();
		backend.completeFailures = 1000;
		const o = steam.add(offer({ message: "" }));
		expect(await processor.handle(o)).toBe("pending");
		backend.completeFailures = 0;
		const next = restart();
		await next.reconcile();
		await next.reconcile();
		expect(steam.callsOf("accept")).toHaveLength(1);
		expect(backend.donations.get(o.id)?.state).toBe("received");
		expect(await next.handle(o)).not.toBe("donated");
		expect(steam.callsOf("accept")).toHaveLength(1);
	});

	test("taken back by the sender before the bot accepted: released", async () => {
		const { backend, restart, steam } = setup();
		const o = steam.add(offer({ message: "", state: OfferState.Canceled }));
		await backend.decideDonation({
			items: [],
			message: "",
			partner: o.partner,
			tradeOfferId: o.id,
		});
		await restart().reconcile();
		expect(steam.callsOf("accept")).toHaveLength(0);
		expect(backend.donations.get(o.id)?.state).toBe("released");
	});

	test("a failed accept is tried again on a later poll", async () => {
		const { advance, backend, processor, steam } = setup();
		const accept = steam.accept.bind(steam);
		let failures = 1;
		steam.accept = (id) => {
			if (failures > 0) {
				failures -= 1;
				return Promise.reject(new Error("Steam is down"));
			}
			return accept(id);
		};
		const o = steam.add(offer({ message: "" }));
		expect(await processor.handle(o)).toBe("error");
		expect(backend.donations.get(o.id)?.state).toBe("accepting");
		advance(10 * 60_000);
		expect(await processor.handle(o)).toBe("donated");
	});
});
