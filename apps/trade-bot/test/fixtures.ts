// biome-ignore-all lint/style/noExcessiveClassesPerFile: the shared test fakes for the backend and Steam ports
// Offer fixtures + fakes (no Steam login anywhere in the tests).
import { Writable } from "node:stream";

import type {
	Backend,
	DeclinePayload,
	DeclineResult,
	FulfilPayload,
	MatchResult,
	OfferRecord,
	PaymentToVerify,
	UnfulfilledOrder,
} from "../src/backend";
import { BackendError } from "../src/backend";
import { createLogger } from "../src/logger";
import type { SteamPort, TradeExchange } from "../src/processor";
import type { OfferItem, OfferSnapshot } from "../src/validator";
import {
	KEY_MARKET_HASH_NAME,
	OfferState,
	TRADE_ROLLED_BACK,
	TradeStatus,
} from "../src/validator";

export const PARTNER = "76561198012345678";
export const OTHER = "76561198087654321";
export const CODE = "HYPE-K7Q2-M9XA";

let assetSeq = 10_000_000_000;
export const key = (overrides: Partial<OfferItem> = {}): OfferItem => {
	assetSeq += 1;
	return {
		amount: 1,
		appid: 440,
		assetid: String(assetSeq),
		contextid: "2",
		craftable: true,
		market_hash_name: KEY_MARKET_HASH_NAME,
		marketable: true,
		tradable: true,
		...overrides,
	};
};
export const keys = (n: number) => Array.from({ length: n }, () => key());

let offerSeq = 6_000_000_000;
export function offer(overrides: Partial<OfferSnapshot> = {}): OfferSnapshot {
	offerSeq += 1;
	return {
		fromRealTimeTrade: false,
		glitched: false,
		id: String(offerSeq),
		isOurOffer: false,
		itemsToGive: [],
		itemsToReceive: keys(2),
		message: `Titan+ payment ${CODE}`,
		partner: PARTNER,
		state: OfferState.Active,
		...overrides,
	};
}

/** Captured JSON log lines. */
export function captureLogger(secrets: string[] = []) {
	const lines: Record<string, unknown>[] = [];
	const raw: string[] = [];
	const destination = new Writable({
		write(chunk, _enc, cb) {
			const text = chunk.toString();
			raw.push(text);
			for (const l of text.split("\n").filter(Boolean)) {
				lines.push(JSON.parse(l));
			}
			cb();
		},
	});
	const { logger, scrubber } = createLogger({
		destination,
		level: "debug",
		secrets,
	});
	return { lines, logger, raw, scrubber };
}

/* --------------------------------- fakes ---------------------------------- */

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
	/** ms; pending orders past expiresAt + grace no longer match. */
	expiresAt: number;
	id: string;
	keysRequired: number;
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
	// biome-ignore lint/style/useThisInClassMethods: a replaceable clock: tests assign their own now
	now = () => Date.now();

	addOrder(o: Partial<FakeOrder> = {}): FakeOrder {
		const order: FakeOrder = {
			code: CODE,
			expiresAt: this.now() + 30 * 60_000,
			id: `order${this.orders.size + 1}`.padEnd(24, "0"),
			keysRequired: 2,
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
				expiresAt: new Date(order.expiresAt).toISOString(),
				id: order.id,
				keysRequired: order.keysRequired,
				months: 1,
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
		return Promise.resolve({
			keysRequired: order.keysRequired,
			status: order.status,
		});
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
		if (input.tradeStatus !== TradeStatus.Complete) {
			return Promise.reject(
				new BackendError(422, "TRADE_NOT_COMPLETE", "not complete")
			);
		}
		if (input.keys.length !== order.keysRequired) {
			return Promise.reject(
				new BackendError(422, "KEY_COUNT_MISMATCH", "count")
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
					id: o.id,
					keysRequired: o.keysRequired,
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

	verifyPayment(input: { tradeOfferId: string; tradeStatus: number }) {
		this.count("verifyPayment", input);
		const payment = this.payments.get(input.tradeOfferId);
		const reversed = TRADE_ROLLED_BACK.has(input.tradeStatus);
		if (payment) {
			payment.tradeStatus = input.tradeStatus;
			payment.reversed = reversed;
		}
		return Promise.resolve({ reversed });
	}
}

/**
 * Fake TradeOfferManager behaviour: offers live in a map, accept/decline
 * change their state like Steam would, and an accepted offer has an
 * exchange (GetTradeStatus) that settles after `exchangeDelayPolls` reads.
 */
export class FakeSteam implements SteamPort {
	offers = new Map<string, OfferSnapshot>();
	escrow = new Map<string, { me: number; them: number }>();
	calls: { id: string; method: string }[] = [];
	/** accept() result; "error-but-accepted" simulates Steam's flaky accept responses. */
	acceptMode: "accepted" | "pending" | "error-but-accepted" | "steam-declines" =
		"accepted";
	/** Number of getOffer polls after accept during which the state stays Active. */
	settleDelayPolls = 0;
	/** Final ETradeStatus of exchanges (per offer override in `tradeStatus`). */
	finalTradeStatus: number = TradeStatus.Complete;
	tradeStatus = new Map<string, number>();
	/** getExchange calls that fail ("no trade id") before the exchange shows up. */
	exchangeErrors = 0;
	/** getExchange reads that return Init/Committed before the final status. */
	exchangeDelayPolls = 0;
	/** Override the received items (new ids) of an exchange. */
	received = new Map<string, OfferItem[]>();
	private readonly pendingSettle = new Map<string, number>();
	private readonly exchangeReads = new Map<string, number>();

	add(o: OfferSnapshot): OfferSnapshot {
		this.offers.set(o.id, structuredClone(o));
		return o;
	}

	callsOf(method: string) {
		return this.calls.filter((c) => c.method === method);
	}

	private get(id: string): OfferSnapshot {
		const o = this.offers.get(id);
		if (!o) {
			throw new Error(`no offer ${id}`);
		}
		return o;
	}

	getOffer(id: string): Promise<OfferSnapshot> {
		this.calls.push({ id, method: "getOffer" });
		const o = this.get(id);
		const left = this.pendingSettle.get(id);
		if (left !== undefined) {
			if (left <= 0) {
				o.state =
					this.acceptMode === "steam-declines"
						? OfferState.InvalidItems
						: OfferState.Accepted;
				this.pendingSettle.delete(id);
			} else {
				this.pendingSettle.set(id, left - 1);
			}
		}
		return Promise.resolve(structuredClone(o));
	}

	getExchange(id: string): Promise<TradeExchange> {
		this.calls.push({ id, method: "getExchange" });
		const o = this.get(id);
		if (o.state !== OfferState.Accepted) {
			return Promise.reject(new Error("no trade id yet"));
		}
		if (this.exchangeErrors > 0) {
			this.exchangeErrors -= 1;
			return Promise.reject(new Error("Data temporarily unavailable"));
		}
		const reads = (this.exchangeReads.get(id) ?? 0) + 1;
		this.exchangeReads.set(id, reads);
		const status =
			reads <= this.exchangeDelayPolls
				? TradeStatus.Init
				: (this.tradeStatus.get(id) ?? this.finalTradeStatus);
		return Promise.resolve({
			received:
				this.received.get(id) ??
				o.itemsToReceive.map((i) => ({ ...i, assetid: `9${i.assetid}` })),
			status,
			tradeId: `7${id}`,
		});
	}

	getEscrowDays(id: string) {
		this.calls.push({ id, method: "getEscrowDays" });
		return Promise.resolve(this.escrow.get(id) ?? { me: 0, them: 0 });
	}

	accept(id: string): Promise<"accepted" | "pending" | "escrow"> {
		this.calls.push({ id, method: "accept" });
		const o = this.get(id);
		if (o.itemsToGive.length) {
			return Promise.reject(new Error("would give items"));
		}
		if (this.acceptMode === "pending") {
			return Promise.resolve("pending");
		}
		this.pendingSettle.set(id, this.settleDelayPolls);
		if (this.acceptMode === "error-but-accepted") {
			return Promise.reject(
				new Error("There was an error accepting this trade offer")
			);
		}
		return Promise.resolve("accepted");
	}

	/** Staff accept a held offer on Steam (outside the bot). */
	staffAccept(id: string): void {
		this.get(id).state = OfferState.Accepted;
	}

	decline(id: string) {
		this.calls.push({ id, method: "decline" });
		this.get(id).state = OfferState.Declined;
		return Promise.resolve();
	}
}
