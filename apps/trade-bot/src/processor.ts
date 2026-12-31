// Offer processing state machine (Steam-library agnostic; driven by the real
// Steam adapter in production and by a fake in tests):
//
//   newOffer / poll sweep ─► backend processed-record check (idempotency)
//     ─► precheck (gives nothing, only tradable keys or refined, code in message)
//        └─ no code ─► donations.ts (the backend decides: gift or decline)
//     ─► backend match (partner + code) ─► exact item and count ─► escrow check
//     ─► backend claim (persists the offer id before accepting)
//     ─► accept (never confirmed: a confirmation request is an anomaly → cancel)
//     ─► wait for Accepted AND the exchange (GetTradeStatus) to be Complete
//        (InEscrow: the backend tells the player; failed: released with the state's reason)
//     ─► the received (new) asset ids are in the bot's backpack (else retry later)
//     ─► backend fulfil with them and offerState Accepted (retried with backoff)
//   reconcile(): accepted/held-but-unfulfilled orders are re-checked on startup and periodically.
//   verifyPayments(): fulfilled trades are re-checked daily for 30 days (Steam rollbacks).
// What happens to one offer: received-offers.ts; from the accept to the credit: order-payment.ts.
import type { Logger } from "pino";

import type { Backend } from "./backend";
import { sleep as realSleep } from "./backoff";
import { type DonationOutcome, Donations } from "./donations";
import { LateCredit } from "./late-credit";
import { audit } from "./logger";
import type { PaidOrder } from "./order-offer-backend";
import { OrderPayment } from "./order-payment";
import { ReceivedOffers } from "./received-offers";
import { reconcileOrders } from "./reconcile-orders";
import type { SteamPort, TradeWaitDeps } from "./trade-wait";
import { type EscrowPolicy, type OfferSnapshot, OfferState } from "./validator";
import { verifyPayments } from "./verify-payments";

export type { SteamPort, TradeExchange } from "./trade-wait";

/** Page-worthy events (also logged as audit lines). */
export type AlertFn = (event: string, fields: Record<string, unknown>) => void;

export interface ProcessorOptions {
	/** Max time to wait for an accepted offer to reach Accepted + Complete. */
	acceptWaitMs?: number;
	alert?: AlertFn;
	backend: Backend;
	escrowPolicy: EscrowPolicy;
	fulfilAttempts?: number;
	logger: Logger;
	now?: () => number;
	/** Base delay for retries (tests use tiny values). */
	retryBaseMs?: number;
	retryMaxMs?: number;
	sleep?: (ms: number) => Promise<void>;
	steam: SteamPort;
}

export type Outcome =
	DonationOutcome | "declined" | "held" | "retry" | "fulfilled";

export class OfferProcessor {
	private readonly backend: Backend;
	private readonly steam: SteamPort;
	private readonly log: Logger;
	private readonly sleep: (ms: number) => Promise<void>;
	private readonly now: () => number;
	private readonly acceptWaitMs: number;
	private readonly fulfilAttempts: number;
	private readonly retryBaseMs: number;
	private readonly retryMaxMs: number;
	private readonly alertFn: AlertFn;
	private readonly donations: Donations;
	private readonly late: LateCredit;
	private readonly payment: OrderPayment;
	private readonly received: ReceivedOffers;
	private readonly tradeWait: TradeWaitDeps;
	/** Offers currently being processed (newOffer + poll sweep can race). */
	private readonly inflight = new Map<string, Promise<Outcome>>();
	/** Offers to skip until the given time (retry-later decisions, finished offers). */
	private readonly cooldown = new Map<string, number>();
	private stopped = false;

	/** Read through a method: `stopped` changes while async work is in flight. */
	private isStopped(): boolean {
		return this.stopped;
	}
	private reconciling: Promise<void> | null = null;

	constructor(options: ProcessorOptions) {
		this.backend = options.backend;
		this.steam = options.steam;
		this.log = options.logger;
		this.sleep = options.sleep ?? ((ms) => realSleep(ms));
		this.now = options.now ?? Date.now;
		this.acceptWaitMs = options.acceptWaitMs ?? 5 * 60_000;
		this.fulfilAttempts = options.fulfilAttempts ?? 8;
		this.retryBaseMs = options.retryBaseMs ?? 2000;
		this.retryMaxMs = options.retryMaxMs ?? 5 * 60_000;
		this.alertFn =
			options.alert ??
			(() => {
				// no alert sink configured: audit log only
			});
		this.late = new LateCredit({
			alarm: (event, fields) => this.alarm(event, fields),
			now: this.now,
		});
		this.tradeWait = {
			isStopped: () => this.stopped,
			log: this.log,
			now: this.now,
			retryBaseMs: this.retryBaseMs,
			sleep: this.sleep,
			steam: this.steam,
		};
		this.donations = new Donations({
			...this.tradeWait,
			acceptWaitMs: this.acceptWaitMs,
			alarm: (event, fields) => this.alarm(event, fields),
			attempts: this.fulfilAttempts,
			backend: this.backend,
			retryMaxMs: this.retryMaxMs,
			steam: this.steam,
		});
		this.payment = new OrderPayment({
			...this.tradeWait,
			acceptWaitMs: this.acceptWaitMs,
			alarm: (event, fields) => this.alarm(event, fields),
			backend: this.backend,
			cooldown: this.cooldown,
			fulfilAttempts: this.fulfilAttempts,
			late: this.late,
			retryMaxMs: this.retryMaxMs,
			steam: this.steam,
		});
		this.received = new ReceivedOffers({
			alarm: (event, fields) => this.alarm(event, fields),
			backend: this.backend,
			cooldown: this.cooldown,
			donations: this.donations,
			escrowPolicy: options.escrowPolicy,
			log: this.log,
			now: this.now,
			payment: this.payment,
			retryBaseMs: this.retryBaseMs,
			retryMaxMs: this.retryMaxMs,
			sleep: this.sleep,
			steam: this.steam,
		});
	}

	/** Audit line + alert sink (page a human). */
	private alarm(event: string, fields: Record<string, unknown>): void {
		audit(this.log, event, { ...fields, alert: true });
		this.alertFn(event, fields);
	}

	/** Stop taking new offers; resolves when in-flight work is done (or timeout). */
	async stop(timeoutMs = 20_000): Promise<void> {
		this.stopped = true;
		const pending = [...this.inflight.values()];
		if (this.reconciling) {
			pending.push(this.reconciling.then(() => "ignored" as const));
		}
		await Promise.race([Promise.allSettled(pending), realSleep(timeoutMs)]);
	}

	get busy(): number {
		return this.inflight.size;
	}

	/** Entry point for newOffer events and poll sweeps. Never throws. */
	handle(offer: OfferSnapshot): Promise<Outcome> {
		const existing = this.inflight.get(offer.id);
		if (existing) {
			return existing;
		}
		if (this.isStopped()) {
			return Promise.resolve("ignored");
		}
		const until = this.cooldown.get(offer.id);
		if (until && until > this.now()) {
			return Promise.resolve("ignored");
		}
		const run = this.received
			.process(offer)
			.catch((error: unknown) => {
				this.log.error(
					{ err: error, tradeOfferId: offer.id },
					"offer processing failed"
				);
				this.cooldown.set(offer.id, this.now() + 60_000);
				return "error" as const;
			})
			.finally(() => this.inflight.delete(offer.id));
		this.inflight.set(offer.id, run);
		return run;
	}

	/** Our own offer was accepted and its order claimed (order-offers.ts): wait and pay. Never throws. */
	async payAccepted(order: PaidOrder): Promise<void> {
		const { count, give: item, orderId, tradeOfferId } = order;
		if (this.isStopped() || this.inflight.has(tradeOfferId)) {
			return; // reconcile() finds it again
		}
		await this.track(tradeOfferId, () =>
			this.payment.awaitAndFulfil(tradeOfferId, orderId, { count, item })
		).catch((error: unknown) => {
			this.log.error({ err: error, tradeOfferId }, "own offer not paid yet");
		});
	}

	/** Poll sweep over active received offers (catches offers whose newOffer was missed). */
	async sweep(offers: OfferSnapshot[]): Promise<void> {
		for (const offer of offers) {
			if (offer.state === OfferState.Active && !offer.isOurOffer) {
				// biome-ignore lint/performance/noAwaitInLoops: one offer at a time (Steam rate limits)
				await this.handle(offer);
			}
		}
	}

	/** Re-check every accepted/held-but-unfulfilled order (startup + periodic). */
	reconcile(): Promise<void> {
		if (this.reconciling) {
			return this.reconciling;
		}
		this.reconciling = this.runReconcile().finally(() => {
			this.reconciling = null;
		});
		return this.reconciling;
	}

	/** Every minute: pages a person when an accepted trade still has no credit. */
	checkLate(): void {
		if (!this.isStopped()) {
			this.late.tick();
		}
	}

	private async runReconcile(): Promise<void> {
		const active = (offer: OfferSnapshot) => {
			this.cooldown.delete(offer.id); // stopped between the record and the accept
			return this.handle(offer);
		};
		const isBusy = (id: string) => this.inflight.has(id);
		await reconcileOrders({
			active,
			backend: this.backend,
			fulfil: ({ count, give: item, id, tradeOfferId }) =>
				this.track(tradeOfferId, () =>
					this.payment.awaitAndFulfil(tradeOfferId, id, { count, item }, 0)
				),
			isBusy,
			isStopped: () => this.stopped,
			late: this.late,
			log: this.log,
			markEscrow: (offerId, orderId) =>
				this.payment.markEscrow(offerId, orderId),
			release: (offerId, orderId, reason, why) =>
				this.payment.release(offerId, orderId, reason, why),
			steam: this.steam,
		});
		await this.donations.reconcile({ active, isBusy });
	}

	/** Post-fulfil verification (Steam rollbacks and reversed offers): ./verify-payments.ts. */
	async verifyPayments(): Promise<void> {
		await verifyPayments({
			alarm: (event, fields) => this.alarm(event, fields),
			backend: this.backend,
			isStopped: () => this.stopped,
			log: this.log,
			steam: this.steam,
		});
	}

	private track(id: string, fn: () => Promise<Outcome>): Promise<Outcome> {
		const run = fn().finally(() => this.inflight.delete(id));
		this.inflight.set(id, run);
		return run;
	}
}
