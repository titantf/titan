// What the bot and the backend know about the offers sent for orders
// (order-offers.ts): which numbers are ours, which one the backend has not
// written down yet, and what became of each.
import type { Logger } from "pino";

import { BackendError, isRetryable } from "./backend";
import { retry } from "./backoff";
import { audit } from "./logger";
import type {
	OpenOrderOffer,
	OrderOfferBackend,
	OrderOfferOrder,
	PaidOrder,
	SentOfferClaim,
} from "./order-offer-backend";
import { asksForOrder, isAccepted, isOurs } from "./order-offer-rules";
import type { AlertFn } from "./processor";
import type { OrderOfferSteam, SentOrderOffer } from "./steam-order-offers";
import { FAILED_STATES } from "./trade-wait";
import { extractOrderCodes } from "./validator";

export interface OrderOfferSenderOptions {
	alert: AlertFn;
	backend: OrderOfferBackend;
	enabled: boolean;
	logger: Logger;
	now?: () => number;
	/** The order is claimed with this offer: wait for the trade and pay it. */
	onAccepted: (order: PaidOrder) => void;
	/** Called before an offer is made (the idle seat leaves the game server, #1332). */
	onWork?: () => void;
	/** The bot takes no new trades now (its inventory is full). */
	paused?: () => boolean;
	retryBaseMs?: number;
	sleep?: (ms: number) => Promise<void>;
	steam: OrderOfferSteam;
}

export class OrderOfferLedger {
	private readonly options: OrderOfferSenderOptions;
	private readonly log: Logger;
	private readonly steam: OrderOfferSteam;
	private readonly backend: OrderOfferBackend;
	/** Offers that give nothing and whose number the backend has, or is told next. */
	readonly known = new Set<string>();
	/** Offer id → order, while the backend has not answered for it. */
	readonly unrecorded = new Map<string, OrderOfferOrder>();
	/** Accepted offers that paid their order, or that staff were told about. */
	readonly settled = new Set<string>();
	/** The open orders the backend named last: it may be away when one is needed. */
	private opened: OpenOrderOffer[] = [];
	/** There was an open offer since the start, also one from before a switch-off. */
	used = false;

	constructor(options: OrderOfferSenderOptions) {
		this.options = options;
		this.log = options.logger;
		this.steam = options.steam;
		this.backend = options.backend;
	}

	alarm(event: string, fields: Record<string, unknown>): void {
		audit(this.log, event, { ...fields, alert: true });
		this.options.alert(event, fields);
	}

	/** The items are here and pay nothing: staff give them back. */
	extraPayment(ref: { orderId: string; tradeOfferId: string }): void {
		this.settled.add(ref.tradeOfferId);
		this.alarm("order_offer.extra_payment", ref);
	}

	/** The next look asks Steam about the offers of this order. */
	isListed(orderId: string): boolean {
		return this.opened.some((o) => o.orderId === orderId);
	}

	withRetry<T>(
		fn: () => Promise<T>,
		shouldRetry: (error: unknown) => boolean = isRetryable
	): Promise<T> {
		return retry(fn, {
			attempts: 4,
			baseMs: this.options.retryBaseMs ?? 2000,
			maxMs: 15_000,
			shouldRetry,
			...(this.options.sleep ? { sleep: this.options.sleep } : {}),
		});
	}

	/** The open orders now, kept for owns(). */
	async refresh(): Promise<OpenOrderOffer[]> {
		this.opened = await this.backend.openOrderOffers();
		this.used ||= this.opened.length > 0;
		return this.opened;
	}

	/**
	 * Asked before the bot is on Steam. Steam names our open offers right after
	 * the start; without this one of ours would look like an intruder's when the
	 * backend is away in that moment.
	 */
	async load(): Promise<void> {
		try {
			await this.withRetry(() => this.refresh());
		} catch (error) {
			this.log.warn({ err: error }, "open offers for orders not loaded");
		}
	}

	/** The number of an open order, or the text of one that is being sent. */
	private isOpen(offer: SentOrderOffer): boolean {
		return this.opened.some(
			(o) =>
				o.tradeOfferId === offer.id ||
				(o.state === "sending" && asksForOrder(offer, o))
		);
	}

	/**
	 * Whether an offer sent from the bot's account is one of ours for an order.
	 * It must give nothing AND belong to an order; anything else, also "could not
	 * check", is an intruder's.
	 */
	async owns(
		offerId: string,
		running: () => Promise<void> | null
	): Promise<boolean> {
		if (this.known.has(offerId)) {
			return true;
		}
		try {
			const offer = await this.withRetry(
				() => this.steam.sentOffer(offerId),
				() => true
			);
			if (offer.itemsToGive.length > 0) {
				return false;
			}
			if (this.isOpen(offer)) {
				return true;
			}
			await running(); // it may be the offer that is being sent right now
			if (this.known.has(offerId)) {
				return true;
			}
			const orderId = await this.withRetry(() =>
				this.backend.orderOfferKnown(offerId)
			);
			if (orderId !== null) {
				this.known.add(offerId);
				return true;
			}
			// Sent right before a crash, so never recorded: the text says which order.
			await this.withRetry(() => this.refresh());
			return this.isOpen(offer) || (await this.adoptLate(offer));
		} catch (error) {
			this.log.error({ err: error, offerId }, "sent offer not verified");
			return false;
		}
	}

	/**
	 * An offer the bot had given up on: Steam did not answer the send and showed
	 * the offer later. The code in its text says which order of this player it is
	 * for. With the number written down it is an offer like any other: the next
	 * look pays the order with it, keeps it or takes it back. false = not ours;
	 * throws when the backend does not answer.
	 */
	async adoptLate(offer: SentOrderOffer): Promise<boolean> {
		const [code, ...more] = extractOrderCodes(offer.message);
		if (offer.itemsToGive.length > 0 || !code || more.length > 0) {
			return false;
		}
		const { id: tradeOfferId, partner } = offer;
		try {
			const orderId = await this.withRetry(() =>
				this.backend.orderOfferMatch({ code, partner })
			);
			if (orderId === null) {
				return false;
			}
			const ref = { orderId, tradeOfferId };
			const keep = await this.withRetry(() => this.backend.orderOfferSent(ref));
			this.known.add(tradeOfferId);
			audit(this.log, "order_offer.found_late", ref);
			if (!keep) {
				await this.settleLate(offer, orderId);
			}
			return true;
		} catch (error) {
			if (isRetryable(error)) {
				throw error;
			}
			// The bot never had this order, or the number is another order's.
			this.log.warn({ err: error, tradeOfferId }, "late offer refused");
			return false;
		}
	}

	/** Its order goes on with another offer, or is over. Never throws. */
	private async settleLate(
		offer: SentOrderOffer,
		orderId: string
	): Promise<void> {
		const ref = { orderId, tradeOfferId: offer.id };
		if (FAILED_STATES.has(offer.state)) {
			return;
		}
		try {
			if (!isAccepted(offer.state)) {
				await this.steam.cancelSentOffer(offer.id);
				return;
			}
			const open = await this.withRetry(() => this.refresh());
			if (open.some((o) => o.orderId === orderId)) {
				return; // the next look asks what this payment is for
			}
			const result = await this.withRetry(() =>
				this.backend.orderOfferAccepted(ref)
			);
			if (result === "claimed" || result === "released") {
				return; // paid as an accepted order, or undone by Steam
			}
		} catch (error) {
			// Accepted in the same moment, still open, or no answer.
			this.log.error({ err: error, ...ref }, "late offer not settled");
		}
		this.extraPayment(ref);
	}

	/**
	 * Close an offer its order does not need. While Steam does not answer it
	 * stays in `unrecorded`, so the next look tries again. One the player accepted
	 * first cannot be closed: order-offer-unknown.ts asks what it pays.
	 */
	async drop(order: OrderOfferOrder, tradeOfferId: string): Promise<void> {
		this.unrecorded.set(tradeOfferId, order);
		const { state } = await this.steam.sentOffer(tradeOfferId);
		if (!(FAILED_STATES.has(state) || isAccepted(state))) {
			await this.steam.cancelSentOffer(tradeOfferId);
		}
		this.unrecorded.delete(tradeOfferId);
	}

	/**
	 * Tell the backend the number. One it does not answer for stays in
	 * `unrecorded` for the next look; one it refuses belongs to no order and is
	 * taken back. false = this offer must not stay open.
	 */
	async record(order: OrderOfferOrder, tradeOfferId: string): Promise<boolean> {
		const { orderId } = order;
		this.known.add(tradeOfferId);
		this.unrecorded.set(tradeOfferId, order);
		try {
			const keep = await this.withRetry(() =>
				this.backend.orderOfferSent({ orderId, tradeOfferId })
			);
			this.unrecorded.delete(tradeOfferId);
			return keep;
		} catch (error) {
			if (!isRetryable(error)) {
				this.alarm("order_offer.refused", {
					code: error instanceof BackendError ? error.code : undefined,
					orderId,
					tradeOfferId,
				});
				await this.steam.cancelSentOffer(tradeOfferId);
				this.unrecorded.delete(tradeOfferId);
			}
			throw error;
		}
	}

	/**
	 * Cancel on Steam, then tell the backend. When the player accepted in the
	 * same moment Steam refuses the cancel: the next look sees it and pays.
	 */
	async takeBack(
		orderId: string,
		offerId: string,
		reason: string
	): Promise<void> {
		await this.steam.cancelSentOffer(offerId);
		await this.release(orderId, reason, offerId);
	}

	/** The player accepted: the order is paid with this offer. */
	async accepted(
		order: OrderOfferOrder,
		offer: SentOrderOffer
	): Promise<SentOfferClaim> {
		const ref = { orderId: order.orderId, tradeOfferId: offer.id };
		if (!isOurs(offer, order)) {
			this.alarm("order_offer.mismatch", ref);
			throw new Error("an accepted offer is not the one of its order");
		}
		this.known.add(offer.id);
		const result = await this.withRetry(() =>
			this.backend.orderOfferAccepted(ref)
		);
		if (result !== "wait") {
			this.settled.add(offer.id);
		}
		if (result === "claimed") {
			audit(this.log, "order_offer.accepted", ref);
			this.options.onAccepted({
				...ref,
				count: order.count,
				give: order.give,
			});
		} else if (result === "extra") {
			this.extraPayment(ref);
		}
		return result;
	}

	async release(
		orderId: string,
		reason: string,
		tradeOfferId?: string
	): Promise<void> {
		await this.withRetry(() =>
			this.backend.releaseOrderOffer({
				orderId,
				reason,
				...(tradeOfferId ? { tradeOfferId } : {}),
			})
		);
		if (!tradeOfferId) {
			// Given up: one that shows up later must be written down first.
			this.opened = this.opened.filter((o) => o.orderId !== orderId);
		}
		audit(this.log, "order_offer.released", { orderId, reason, tradeOfferId });
	}
}
