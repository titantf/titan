// Offers the bot sends for orders by itself, so the player only accepts. OFF
// unless ORDER_OFFERS_ENABLED is set, and the backend has a switch of its own;
// with either one off no offer is made, and open ones are taken back.
//
//   claim (one order) ─► earlier offer on Steam? ─► trade hold ─► pick the items
//     from the player's backpack ─► still wanted? ─► send ─► record the number
//     ─► accepted ─► the order is claimed ─► processor.ts waits and pays it
//
// Such an offer only asks for items. One that gives an item, or asks for
// anything but the order, is cancelled and staff are told. An order gets a new
// offer only when Steam shows none with its text that is still open.
import type { Logger } from "pino";

import { sleep as realSleep } from "./backoff";
import { audit } from "./logger";
import type {
	OpenOrderOffer,
	OrderOfferBackend,
	OrderOfferJob,
	OrderOfferOrder,
	SentOfferClaim,
} from "./order-offer-backend";
import {
	OrderOfferLedger,
	type OrderOfferSenderOptions,
} from "./order-offer-ledger";
import {
	asksForOrder,
	isAccepted,
	isFinalAnswer,
	isOurs,
	judge,
	prepareOffer,
} from "./order-offer-rules";
import { UnknownPayments } from "./order-offer-unknown";
import {
	NotSentError,
	type OrderOfferSteam,
	type SentOrderOffer,
} from "./steam-order-offers";
import { LIVE_SENT_STATES } from "./steam-payouts";
import { FAILED_STATES } from "./trade-wait";

/**
 * A send without an answer that Steam does not show after this long did not
 * happen. Counted from the server's "ready", the last step before the send.
 */
const UNCLEAR_AFTER_MS = 10 * 60_000;
/** Steam's clock and ours may differ by this much when looking for an offer. */
const CLOCK_SLACK_MS = 10 * 60_000;
/** New offers per look, so open ones are never kept waiting for long. */
const MAX_NEW_PER_TICK = 5;
/** EResult of a send Steam refused for sure: access denied, limits, items gone. */
const REFUSED = new Set([15, 25, 26, 50]);

export class OrderOfferSender {
	private readonly options: OrderOfferSenderOptions;
	private readonly log: Logger;
	private readonly now: () => number;
	private readonly steam: OrderOfferSteam;
	private readonly backend: OrderOfferBackend;
	private readonly ledger: OrderOfferLedger;
	private readonly unknown: UnknownPayments;
	private running: Promise<void> | null = null;
	private stopped = false;

	constructor(options: OrderOfferSenderOptions) {
		this.options = options;
		this.log = options.logger;
		this.now = options.now ?? Date.now;
		this.steam = options.steam;
		this.backend = options.backend;
		this.ledger = new OrderOfferLedger(options);
		this.unknown = new UnknownPayments(options, this.ledger);
	}

	/** Before the bot is on Steam: which offers are ours. Never throws. */
	load(): Promise<void> {
		return this.ledger.load();
	}

	private isStopped(): boolean {
		return this.stopped;
	}

	/** Steam reads change nothing, so they may be asked again. */
	private readSteam<T>(fn: () => Promise<T>): Promise<T> {
		return this.ledger.withRetry(
			fn,
			(error) => !(this.isStopped() || isFinalAnswer(error))
		);
	}

	async stop(timeoutMs = 20_000): Promise<void> {
		this.stopped = true;
		await Promise.race([this.running, realSleep(timeoutMs)]);
	}

	/** Look after the open offers, then send new ones. Never throws. */
	tick(): Promise<void> {
		if (this.isStopped()) {
			return Promise.resolve();
		}
		this.running ??= this.run()
			.catch((error: unknown) => {
				this.log.warn({ err: error }, "offers for orders not checked");
			})
			.finally(() => {
				this.running = null;
			});
		return this.running;
	}

	/** Whether an offer sent from the bot's account is one of ours (order-offer-ledger.ts). */
	owns(offerId: string): Promise<boolean> {
		return this.ledger.owns(offerId, () => this.running);
	}

	private async run(): Promise<void> {
		await this.recordWaiting();
		const open = await this.ledger.refresh();
		if (open.length > 0) {
			await this.finishOpen(open);
		}
		await this.unknown.look(this.now());
		for (let sent = 0; sent < MAX_NEW_PER_TICK; sent += 1) {
			if (
				!this.options.enabled ||
				this.isStopped() ||
				this.options.paused?.()
			) {
				return;
			}
			// biome-ignore lint/performance/noAwaitInLoops: one offer at a time (Steam rate limits)
			const job = await this.backend.claimOrderOffer();
			if (!job) {
				return;
			}
			await this.send(job);
		}
	}

	/* --------------------------------- open -------------------------------- */

	/** One question to Steam answers for every open offer. */
	private async finishOpen(open: OpenOrderOffer[]): Promise<void> {
		const oldest = Math.min(...open.map((o) => Date.parse(o.since)));
		const sent = await this.steam.sentSince(oldest - CLOCK_SLACK_MS);
		for (const order of open) {
			if (this.isStopped()) {
				return;
			}
			const mine = sent.filter((o) => o.message === order.message);
			try {
				if (order.tradeOfferId) {
					// biome-ignore lint/performance/noAwaitInLoops: one offer at a time (Steam rate limits)
					await this.finish(order, order.tradeOfferId, mine);
				} else {
					await this.recover(order, mine);
				}
			} catch (error) {
				this.log.warn(
					{
						err: error,
						orderId: order.orderId,
						tradeOfferId: order.tradeOfferId,
					},
					"offer check failed"
				);
			}
		}
	}

	private async finish(
		order: OpenOrderOffer,
		tradeOfferId: string,
		mine: SentOrderOffer[]
	): Promise<void> {
		const current =
			mine.find((o) => o.id === tradeOfferId) ??
			(await this.steam.sentOffer(tradeOfferId));
		const others = mine.filter((o) => o.id !== tradeOfferId);
		this.warnOfForeign(order, others);
		if (await this.payWithOne(order, [current, ...others], tradeOfferId)) {
			return;
		}
		await this.cancelAll(others);
		await this.follow(order, current, order.cancel);
	}

	/** Offers with the text of this order that are not for it: staff look at them. */
	private warnOfForeign(
		order: OrderOfferOrder,
		offers: SentOrderOffer[]
	): void {
		for (const offer of offers) {
			if (!(FAILED_STATES.has(offer.state) || isOurs(offer, order))) {
				this.ledger.alarm("order_offer.mismatch", {
					orderId: order.orderId,
					tradeOfferId: offer.id,
				});
			}
		}
	}

	/** One offer per order is enough. */
	private async cancelAll(offers: SentOrderOffer[]): Promise<void> {
		for (const offer of offers) {
			if (!(FAILED_STATES.has(offer.state) || isAccepted(offer.state))) {
				// biome-ignore lint/performance/noAwaitInLoops: one offer at a time (Steam rate limits)
				await this.steam.cancelSentOffer(offer.id);
			}
		}
	}

	/**
	 * The first accepted offer that counts pays the order; the others must not
	 * be accepted as well. false = none of them was accepted.
	 */
	private async payWithOne(
		order: OrderOfferOrder,
		offers: SentOrderOffer[],
		recorded: string | null
	): Promise<boolean> {
		for (const offer of offers) {
			if (!(isAccepted(offer.state) && isOurs(offer, order))) {
				continue;
			}
			// biome-ignore lint/performance/noAwaitInLoops: the first one that counts is enough
			const result = await this.pay(order, offer, recorded);
			if (result !== "released") {
				const others = offers.filter((o) => o.id !== offer.id);
				await this.dropOthers(order, others, result);
				return true;
			}
		}
		return false;
	}

	/** The backend only takes a payment with a number it knows. */
	private async pay(
		order: OrderOfferOrder,
		offer: SentOrderOffer,
		recorded: string | null
	): Promise<SentOfferClaim> {
		if (offer.id !== recorded) {
			await this.ledger.record(order, offer.id);
		}
		return this.ledger.accepted(order, offer);
	}

	/** Never throws: the order is settled, what is left over is for staff. */
	private async dropOthers(
		order: OrderOfferOrder,
		others: SentOrderOffer[],
		result: SentOfferClaim
	): Promise<void> {
		for (const other of others) {
			try {
				// biome-ignore lint/performance/noAwaitInLoops: one offer at a time (Steam rate limits)
				if (await this.isSettled(order, other, result)) {
					continue;
				}
			} catch (error) {
				// Accepted in the same moment, or still open.
				this.log.error(
					{ err: error, tradeOfferId: other.id },
					"second offer not settled"
				);
			}
			this.ledger.extraPayment({
				orderId: order.orderId,
				tradeOfferId: other.id,
			});
		}
	}

	/** false = the player accepted this one too, and it pays nothing. */
	private async isSettled(
		order: OrderOfferOrder,
		other: SentOrderOffer,
		result: SentOfferClaim
	): Promise<boolean> {
		if (FAILED_STATES.has(other.state)) {
			return true;
		}
		if (!isAccepted(other.state)) {
			await this.ledger.withRetry(
				() => this.steam.cancelSentOffer(other.id),
				() => true
			);
			return true;
		}
		// On "wait" the order stays open and the next look asks again.
		if (result === "wait" || !isOurs(other, order)) {
			return true;
		}
		return (await this.pay(order, other, null)) !== "wait";
	}

	/** Claimed, but no number was recorded (a crash, or Steam did not answer): is it there? */
	private async recover(
		order: OpenOrderOffer,
		mine: SentOrderOffer[]
	): Promise<void> {
		const waiting = [...this.ledger.unrecorded.values()];
		if (waiting.some((o) => o.orderId === order.orderId)) {
			return; // the bot has the number: recordWaiting() goes on with it
		}
		if (await this.adopt(order, mine)) {
			return;
		}
		if (this.now() - Date.parse(order.claimedAt) > UNCLEAR_AFTER_MS) {
			await this.ledger.release(
				order.orderId,
				order.cancel ? "NOT_NEEDED" : "STEAM_UNAVAILABLE"
			);
		}
	}

	/** Go on with an offer Steam already has for this order. false = there is none. */
	private async adopt(
		order: OrderOfferOrder,
		found: SentOrderOffer[]
	): Promise<boolean> {
		this.warnOfForeign(order, found);
		if (await this.payWithOne(order, found, null)) {
			return true;
		}
		const live = found.filter(
			(o) =>
				LIVE_SENT_STATES.has(o.state) &&
				!isAccepted(o.state) &&
				isOurs(o, order)
		);
		for (const offer of live) {
			// biome-ignore lint/performance/noAwaitInLoops: the first one that counts is enough
			if (await this.ledger.record(order, offer.id)) {
				await this.follow(order, offer, false);
				await this.cancelAll(live.filter((o) => o.id !== offer.id));
				return true;
			}
			await this.steam.cancelSentOffer(offer.id);
		}
		return false;
	}

	/** What Steam says about an offer the backend knows. */
	private async follow(
		order: OrderOfferOrder,
		offer: SentOrderOffer,
		cancel: boolean
	): Promise<void> {
		const ref = { orderId: order.orderId, tradeOfferId: offer.id };
		const verdict = judge(offer, order, cancel);
		if (verdict.action === "accepted") {
			await this.ledger.accepted(order, offer);
			return;
		}
		if (verdict.action === "release") {
			await this.ledger.release(ref.orderId, verdict.reason, offer.id);
			return;
		}
		if (asksForOrder(offer, order)) {
			this.ledger.known.add(offer.id);
		}
		if (verdict.action === "takeBack") {
			if (verdict.alarm) {
				this.ledger.alarm(verdict.alarm, ref);
			}
			await this.ledger.takeBack(ref.orderId, offer.id, verdict.reason);
		}
	}

	/* --------------------------------- send -------------------------------- */

	private async send(job: OrderOfferJob): Promise<void> {
		const { orderId } = job;
		this.options.onWork?.();
		let assetIds: string[];
		try {
			const since = Date.parse(job.since) - CLOCK_SLACK_MS;
			const sent = await this.readSteam(() => this.steam.sentSince(since));
			const mine = sent.filter((o) => o.message === job.message);
			if (await this.adopt(job, mine)) {
				return;
			}
			const prepared = await prepareOffer(job, this.steam, (fn) =>
				this.readSteam(fn)
			);
			if (typeof prepared === "string") {
				await this.ledger.release(orderId, prepared);
				return;
			}
			assetIds = prepared;
		} catch (error) {
			// Nothing was sent: the player can ask again or use the code.
			this.log.warn({ err: error, orderId }, "offer not prepared");
			await this.ledger.release(orderId, "STEAM_UNAVAILABLE");
			return;
		}
		if (!(await this.isReady(orderId))) {
			await this.ledger.release(orderId, "NOT_NEEDED");
			return;
		}
		let offerId: string;
		try {
			const sent = await this.steam.askForItems({
				assetIds,
				message: job.message,
				steamId: job.steamId,
				token: job.token,
			});
			({ offerId } = sent);
			audit(this.log, "order_offer.sent", {
				count: job.count,
				give: job.give,
				orderId,
				status: sent.status,
				tradeOfferId: offerId,
			});
		} catch (error) {
			if (
				error instanceof NotSentError ||
				REFUSED.has(Number((error as { eresult?: unknown }).eresult))
			) {
				this.log.warn({ err: error, orderId }, "offer refused");
				await this.ledger.release(orderId, "SEND_FAILED");
				return;
			}
			// It may exist all the same: recover() looks for it, nothing is resent.
			this.log.warn({ err: error, orderId }, "offer not answered by Steam");
			return;
		}
		// From here the number is never lost, whatever fails next.
		await this.check(job, offerId, await this.ledger.record(job, offerId));
	}

	/** The server's last word before the offer; no answer counts as no. */
	private async isReady(orderId: string): Promise<boolean> {
		try {
			return await this.ledger.withRetry(() =>
				this.backend.orderOfferReady(orderId)
			);
		} catch (error) {
			this.log.warn({ err: error, orderId }, "order not confirmed");
			return false;
		}
	}

	/** Read the new offer back from Steam: it must be exactly what was meant. */
	private async check(
		order: OrderOfferOrder,
		offerId: string,
		keep: boolean
	): Promise<void> {
		if (!keep) {
			await this.ledger.drop(order, offerId);
			return;
		}
		try {
			await this.follow(order, await this.steam.sentOffer(offerId), false);
		} catch (error) {
			// The next look does the same check.
			this.log.warn(
				{ err: error, tradeOfferId: offerId },
				"offer not read back"
			);
		}
	}

	private async recordWaiting(): Promise<void> {
		// A copy: an offer that is still not closed goes back in for the next look.
		for (const [tradeOfferId, order] of [...this.ledger.unrecorded]) {
			try {
				// biome-ignore lint/performance/noAwaitInLoops: one offer at a time
				await this.check(
					order,
					tradeOfferId,
					await this.ledger.record(order, tradeOfferId)
				);
			} catch (error) {
				this.log.warn({ err: error, tradeOfferId }, "offer not recorded yet");
			}
		}
	}
}
