// A fake backend that mirrors the server's rules for orders and donations.
import type {
	Backend,
	DeclinePayload,
	DeclineResult,
	FulfilPayload,
	MatchResult,
	OfferRecord,
	PaymentToVerify,
	UnfulfilledOrder,
	VerifyPayload,
} from "../src/backend";
import { BackendError } from "../src/backend";
import type {
	DonationDecision,
	DonationOffer,
	PendingDonation,
} from "../src/donation-backend";
import {
	type BotItem,
	OfferState,
	TRADE_ROLLED_BACK,
	TradeStatus,
} from "../src/validator";
import { CODE, PARTNER } from "./fixtures";

/** Mirrors the server's trade-states.ts: offer states that reverse a paid trade. */
const REVERSED_OFFER_STATES = new Set<number>([
	OfferState.Countered,
	OfferState.Canceled,
	OfferState.InvalidItems,
]);

type FakeStatus =
	| "pending"
	| "held"
	| "accepted"
	| "fulfilled"
	| "cancelled"
	| "expired"
	| "failed";

interface FakeOrder {
	code: string;
	count: number;
	/** ms; pending orders past expiresAt + grace no longer match. */
	expiresAt: number;
	give: BotItem;
	id: string;
	status: FakeStatus;
	steamId: string;
	tradeOfferId: string | null;
}

const GRACE_MS = 2 * 60_000;
const CLOSED: Partial<Record<FakeStatus, string>> = {
	cancelled: "ORDER_CANCELLED",
	expired: "ORDER_EXPIRED",
	failed: "ORDER_NOT_PENDING",
	fulfilled: "ORDER_ALREADY_PAID",
	held: "ORDER_HELD",
};

/** Mirrors the server's orders.ts rules (status, expiry, hold, fulfil checks). */
export class FakeBackend implements Backend {
	orders = new Map<string, FakeOrder>();
	records = new Map<string, OfferRecord>();
	calls: { args: unknown; method: string }[] = [];
	/** Number of upcoming fulfil calls that fail with a retryable 503. */
	fulfilFailures = 0;
	/** Number of upcoming declined calls that fail with a retryable 503. */
	declineFailures = 0;
	/** The order was taken by another offer in between: holds are refused. */
	refuseHolds = false;
	fulfilled: FulfilPayload[] = [];
	declines: DeclinePayload[] = [];
	payments = new Map<string, { reversed: boolean; tradeStatus: number }>();
	donations = new Map<
		string,
		{ offer: DonationOffer; state: "accepting" | "received" | "released" }
	>();
	/** Why the next offers without a code are no gift (null = they are one). */
	donationRefusal: string | null = null;
	/** Number of upcoming completeDonation calls that fail with a retryable 503. */
	completeFailures = 0;
	now = () => Date.now();

	addOrder(o: Partial<FakeOrder> = {}): FakeOrder {
		const order: FakeOrder = {
			code: CODE,
			count: 2,
			expiresAt: this.now() + 30 * 60_000,
			give: "keys",
			id: `order${this.orders.size + 1}`.padEnd(24, "0"),
			status: "pending",
			steamId: PARTNER,
			tradeOfferId: null,
			...o,
		};
		this.orders.set(order.id, order);
		return order;
	}

	private count(method: string, args: unknown) {
		this.calls.push({ args, method });
	}

	callsOf(method: string) {
		return this.calls.filter((c) => c.method === method);
	}

	match(partner: string, code: string): Promise<MatchResult> {
		this.count("match", { code, partner });
		const order = [...this.orders.values()].find((o) => o.code === code);
		if (!order) {
			return Promise.resolve({ ok: false, reason: "ORDER_NOT_FOUND" });
		}
		if (order.steamId !== partner) {
			return Promise.resolve({ ok: false, reason: "PARTNER_MISMATCH" });
		}
		const closed = CLOSED[order.status];
		if (closed) {
			return Promise.resolve({ ok: false, orderId: order.id, reason: closed });
		}
		if (order.status === "pending" && order.expiresAt + GRACE_MS < this.now()) {
			return Promise.resolve({
				ok: false,
				orderId: order.id,
				reason: "ORDER_EXPIRED",
			});
		}
		return Promise.resolve({
			ok: true,
			order: {
				code: order.code,
				count: order.count,
				expiresAt: new Date(order.expiresAt).toISOString(),
				give: order.give,
				id: order.id,
				status: order.status,
				steamId: order.steamId,
				tradeOfferId: order.tradeOfferId,
				userId: "u1",
			},
		});
	}

	claim(input: { orderId: string; partner: string; tradeOfferId: string }) {
		this.count("claim", input);
		const order = this.orders.get(input.orderId);
		const retryOfSameClaim =
			order?.tradeOfferId === input.tradeOfferId &&
			(order.status === "accepted" || order.status === "fulfilled");
		if (!order || (order.status !== "pending" && !retryOfSameClaim)) {
			return Promise.reject(new BackendError(409, "ORDER_NOT_CLAIMABLE", "no"));
		}
		order.status = order.status === "fulfilled" ? "fulfilled" : "accepted";
		order.tradeOfferId = input.tradeOfferId;
		this.records.set(input.tradeOfferId, {
			orderId: order.id,
			reason: "",
			state: "claimed",
			tradeOfferId: input.tradeOfferId,
		});
		return Promise.resolve({ status: order.status });
	}

	release(input: { orderId: string; reason: string; tradeOfferId: string }) {
		this.count("release", input);
		const order = this.orders.get(input.orderId);
		if (
			(order?.status === "accepted" || order?.status === "held") &&
			order.tradeOfferId === input.tradeOfferId
		) {
			order.status = "pending";
			order.tradeOfferId = null;
			this.records.set(input.tradeOfferId, {
				orderId: order.id,
				reason: input.reason,
				state: "released",
				tradeOfferId: input.tradeOfferId,
			});
		}
		return Promise.resolve();
	}

	fulfil(input: FulfilPayload) {
		this.count("fulfil", input);
		if (this.fulfilFailures > 0) {
			this.fulfilFailures -= 1;
			return Promise.reject(new BackendError(503, "UNAVAILABLE", "down"));
		}
		const order = this.orders.get(input.orderId);
		if (!order || order.tradeOfferId !== input.tradeOfferId) {
			return Promise.reject(
				new BackendError(409, "OFFER_ORDER_MISMATCH", "no")
			);
		}
		if (order.status === "fulfilled") {
			return Promise.resolve({ duplicate: true });
		}
		if (order.status !== "accepted" && order.status !== "held") {
			return Promise.reject(
				new BackendError(409, "ORDER_NOT_FULFILLABLE", order.status)
			);
		}
		if (
			input.offerState !== undefined &&
			input.offerState !== OfferState.Accepted
		) {
			return Promise.reject(
				new BackendError(422, "OFFER_NOT_ACCEPTED", "not accepted")
			);
		}
		if (input.tradeStatus !== TradeStatus.Complete) {
			return Promise.reject(
				new BackendError(422, "TRADE_NOT_COMPLETE", "not complete")
			);
		}
		if (input.assetIds.length !== order.count || input.item !== order.give) {
			return Promise.reject(
				new BackendError(422, "ITEM_COUNT_MISMATCH", "count")
			);
		}
		order.status = "fulfilled";
		this.fulfilled.push(input);
		this.payments.set(input.tradeOfferId, {
			reversed: false,
			tradeStatus: input.tradeStatus,
		});
		this.records.set(input.tradeOfferId, {
			orderId: order.id,
			reason: "",
			state: "fulfilled",
			tradeOfferId: input.tradeOfferId,
		});
		return Promise.resolve({ duplicate: false });
	}

	declined(input: DeclinePayload): Promise<DeclineResult> {
		this.count("declined", input);
		if (this.declineFailures > 0) {
			this.declineFailures -= 1;
			return Promise.reject(new BackendError(503, "UNAVAILABLE", "down"));
		}
		this.declines.push(input);
		let state = input.state ?? "declined";
		if (state === "held") {
			const order = input.orderId ? this.orders.get(input.orderId) : undefined;
			if (order?.status === "pending" && !this.refuseHolds) {
				order.status = "held";
				order.tradeOfferId = input.tradeOfferId;
			} else {
				state = "declined";
			}
		}
		this.records.set(input.tradeOfferId, {
			orderId: input.orderId ?? null,
			reason: input.reason,
			state,
			tradeOfferId: input.tradeOfferId,
		});
		return Promise.resolve({ recorded: true, state });
	}

	offer(tradeOfferId: string) {
		this.count("offer", tradeOfferId);
		return Promise.resolve(this.records.get(tradeOfferId) ?? null);
	}

	unfulfilled(): Promise<UnfulfilledOrder[]> {
		this.count("unfulfilled", null);
		return Promise.resolve(
			[...this.orders.values()]
				.filter(
					(o) =>
						(o.status === "accepted" || o.status === "held") && o.tradeOfferId
				)
				.map((o) => ({
					acceptedAt: null,
					count: o.count,
					give: o.give,
					id: o.id,
					status: o.status as "accepted" | "held",
					steamId: o.steamId,
					tradeOfferId: o.tradeOfferId as string,
				}))
		);
	}

	paymentsToVerify(): Promise<PaymentToVerify[]> {
		this.count("paymentsToVerify", null);
		return Promise.resolve(
			[...this.payments.entries()]
				.filter(([, p]) => !p.reversed)
				.map(([tradeOfferId]) => ({
					orderId: "",
					receivedAt: new Date().toISOString(),
					tradeOfferId,
				}))
		);
	}

	markEscrow(input: { orderId: string; tradeOfferId: string }) {
		this.count("markEscrow", input);
		return Promise.resolve({ marked: true });
	}

	verifyPayment(input: VerifyPayload) {
		this.count("verifyPayment", input);
		const payment = this.payments.get(input.tradeOfferId);
		const reversed =
			TRADE_ROLLED_BACK.has(input.tradeStatus) ||
			REVERSED_OFFER_STATES.has(input.offerState ?? OfferState.Accepted);
		if (payment) {
			payment.tradeStatus = input.tradeStatus;
			payment.reversed = reversed;
		}
		return Promise.resolve({ reversed });
	}

	/* Mirrors the server's donations.ts: decided once, completed once. */

	decideDonation(input: DonationOffer): Promise<DonationDecision> {
		this.count("decideDonation", input);
		const known = this.donations.get(input.tradeOfferId);
		if (known) {
			return Promise.resolve({
				action: known.state === "accepting" ? "accept" : "done",
			});
		}
		if (this.donationRefusal) {
			return Promise.resolve({
				action: "decline",
				reason: this.donationRefusal,
			});
		}
		this.donations.set(input.tradeOfferId, {
			offer: input,
			state: "accepting",
		});
		this.setDonation(input.tradeOfferId, "claimed", "");
		return Promise.resolve({ action: "accept" });
	}

	private setDonation(
		tradeOfferId: string,
		state: OfferRecord["state"],
		reason: string
	) {
		this.records.set(tradeOfferId, {
			orderId: null,
			reason,
			state,
			tradeOfferId,
		});
	}

	completeDonation(input: { tradeId: string; tradeOfferId: string }) {
		this.count("completeDonation", input);
		if (this.completeFailures > 0) {
			this.completeFailures -= 1;
			return Promise.reject(new BackendError(503, "UNAVAILABLE", "down"));
		}
		const row = this.donations.get(input.tradeOfferId);
		if (!row || row.state === "released") {
			return Promise.reject(new BackendError(409, "DONATION_RELEASED", "no"));
		}
		const duplicate = row.state === "received";
		row.state = "received";
		this.setDonation(input.tradeOfferId, "fulfilled", "");
		return Promise.resolve({ duplicate });
	}

	releaseDonation(input: { reason: string; tradeOfferId: string }) {
		this.count("releaseDonation", input);
		const row = this.donations.get(input.tradeOfferId);
		if (row?.state !== "accepting") {
			return Promise.resolve({ released: false });
		}
		row.state = "released";
		this.setDonation(input.tradeOfferId, "released", input.reason);
		return Promise.resolve({ released: true });
	}

	pendingDonations(): Promise<PendingDonation[]> {
		this.count("pendingDonations", null);
		return Promise.resolve(
			[...this.donations.values()]
				.filter((d) => d.state === "accepting")
				.map((d) => ({
					createdAt: new Date().toISOString(),
					partner: d.offer.partner,
					tradeOfferId: d.offer.tradeOfferId,
				}))
		);
	}
}
