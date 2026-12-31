// Withdrawals: Refined Metal, or items the player chose. OFF unless
// PAYOUTS_ENABLED is set, and the backend has a switch and a start date of its
// own; with either one off nothing is claimed and no offer is ever created.
//
//   claim (one approved withdrawal) ─► send ─► record the offer id
//     ─► confirmed on the phone by staff ─► player told ─► accepted
//     ─► exchange Complete ─► settle
//
// Nothing is sent twice. The backend hands a withdrawal out once. When a send
// ends unclear, the bot looks for the offer by its text and otherwise leaves the
// withdrawal to staff; it never tries a second send. It also looks for an offer
// with the same text before it sends. Gems go back only when Steam shows a final
// state in which the metal never left. Offers that pay no withdrawal are taken
// back (./payout-leftovers).
import type { Logger } from "pino";

import { BackendError, isRetryable } from "./backend";
import { sleep as realSleep, retry } from "./backoff";
import { audit } from "./logger";
import type {
	OpenPayout,
	PayoutBackend,
	PayoutOrder,
	UnrecordedOffer,
} from "./payout-backend";
import { PayoutChecks, type PayoutSenderOptions } from "./payout-checks";
import { choose, contents, givenAssets } from "./payout-choice";
import { PayoutEnd } from "./payout-end";
import { isOfferOf, LeftoverOffers } from "./payout-leftovers";
import type { PayoutSteam, SentOffer } from "./steam-payouts";
import { FAILED_STATES, RETURN_REASON, stateName } from "./trade-wait";
import { type OfferItem, OfferState } from "./validator";

/** An unrecorded offer not found on Steam after this long does not exist. */
const UNCLEAR_AFTER_MS = 10 * 60_000;
/** Offers nobody confirmed or accepted are taken back after this long. */
const OFFER_MAX_AGE_MS = 3 * 24 * 60 * 60_000;
/** Steam's clock and ours may differ by this much when looking for an offer. */
const CLOCK_SLACK_MS = 10 * 60_000;

export class PayoutSender {
	private readonly options: PayoutSenderOptions;
	private readonly log: Logger;
	private readonly now: () => number;
	private readonly steam: PayoutSteam;
	private readonly backend: PayoutBackend;
	private readonly checks: PayoutChecks;
	private readonly end: PayoutEnd;
	/** Offers this bot sent for a withdrawal. */
	private readonly known = new Set<string>();
	private readonly leftovers: LeftoverOffers;
	/** The open withdrawals the backend named last, kept for owns(). */
	private opened: OpenPayout[] = [];
	/** By offer id. Recorded or refused first, before anything else happens. */
	private readonly unrecorded = new Map<string, UnrecordedOffer>();
	private running: Promise<void> | null = null;
	private stopped = false;

	constructor(options: PayoutSenderOptions) {
		this.options = options;
		this.log = options.logger;
		this.now = options.now ?? Date.now;
		this.steam = options.steam;
		this.backend = options.backend;
		this.checks = new PayoutChecks({
			alarm: (event, fields) => this.alarm(event, fields),
			isStopped: () => this.stopped,
			options,
			withRetry: (fn) => this.withRetry(fn),
		});
		this.end = new PayoutEnd({
			backend: options.backend,
			logger: options.logger,
			release: (orderId, reason) => this.release(orderId, reason),
			steam: options.steam,
		});
		this.leftovers = new LeftoverOffers({
			alert: options.alert,
			backend: options.backend,
			logger: options.logger,
			steam: options.steam,
		});
	}

	private alarm(event: string, fields: Record<string, unknown>): void {
		audit(this.log, event, { ...fields, alert: true });
		this.options.alert(event, fields);
	}

	private isStopped(): boolean {
		return this.stopped;
	}

	private withRetry<T>(fn: () => Promise<T>): Promise<T> {
		return retry(fn, {
			attempts: 4,
			baseMs: this.options.retryBaseMs ?? 2000,
			maxMs: 15_000,
			shouldRetry: isRetryable,
			...(this.options.sleep ? { sleep: this.options.sleep } : {}),
		});
	}

	async stop(timeoutMs = 20_000): Promise<void> {
		this.stopped = true;
		await Promise.race([this.running, realSleep(timeoutMs)]);
	}

	/** Finish what is open, then send at most one new withdrawal. Never throws. */
	tick(): Promise<void> {
		if (this.isStopped()) {
			return Promise.resolve();
		}
		this.running ??= this.run()
			.catch((error: unknown) => {
				this.log.warn({ err: error }, "withdrawals not checked");
			})
			.finally(() => {
				this.running = null;
			});
		return this.running;
	}

	/** The open withdrawals as the backend has them now. */
	private async refresh() {
		const answer = await this.backend.openPayouts();
		this.opened = answer.payouts;
		return answer;
	}

	/**
	 * Asked before the bot is on Steam. Steam names our open offers right after
	 * the start; without this one of ours would look like an intruder's when the
	 * backend is away in that moment. Never throws.
	 */
	async load(): Promise<void> {
		if (!this.options.enabled) {
			return;
		}
		try {
			await this.withRetry(() => this.refresh());
		} catch (error) {
			this.log.warn({ err: error }, "open withdrawals not loaded");
		}
	}

	/**
	 * Whether an offer sent from the bot's account belongs to a withdrawal. While
	 * the switch is off none does: every sent offer is then an intruder's.
	 */
	async owns(offerId: string): Promise<boolean> {
		if (!this.options.enabled) {
			return false;
		}
		await this.running; // it may be the offer that is being sent right now
		if (this.known.has(offerId)) {
			return true;
		}
		try {
			await this.withRetry(() => this.refresh());
		} catch (error) {
			// Its last answer still says which offers are ours.
			this.log.warn({ err: error, offerId }, "open withdrawals not read");
		}
		const open = this.opened;
		try {
			if (open.some((p) => p.tradeOfferId === offerId)) {
				this.known.add(offerId);
				return true;
			}
			// Sent right before a crash, so never recorded: the offer says which one.
			const offer = await this.steam.sentOffer(offerId);
			return open.some((p) => p.state === "sending" && isOfferOf(offer, p));
		} catch (error) {
			this.log.error({ err: error, offerId }, "sent offer not verified");
			return false;
		}
	}

	/**
	 * Whether the bot made this offer itself and is taking it back. Also while
	 * the switch is off: an offer from before is still closed.
	 */
	async cancelling(offerId: string): Promise<boolean> {
		await this.running;
		return this.leftovers.ours(offerId);
	}

	private async run(): Promise<void> {
		await this.leftovers.run();
		await this.recordWaiting();
		const { payouts: open, reservedAssetIds } = await this.refresh();
		for (const payout of open) {
			if (this.isStopped()) {
				return;
			}
			const ctx = {
				orderId: payout.orderId,
				tradeOfferId: payout.tradeOfferId,
			};
			try {
				if (payout.tradeOfferId) {
					// biome-ignore lint/performance/noAwaitInLoops: one offer at a time (Steam rate limits)
					await this.follow(payout, payout.tradeOfferId);
				} else {
					await this.recover(payout);
				}
			} catch (error) {
				this.log.warn({ ...ctx, err: error }, "withdrawal check failed");
			}
		}
		const busy =
			this.unrecorded.size > 0 || open.some((p) => p.state === "sending");
		if (this.options.enabled && !busy && !this.isStopped()) {
			// Read the items first: while Steam is down nothing is claimed.
			const free = await this.steam.freeItems();
			const claimed = await this.backend.claimPayout();
			if (claimed.payout) {
				// An item can be reserved between the two answers: both lists count.
				const reserved = [...reservedAssetIds, ...claimed.reservedAssetIds];
				await this.send(claimed.payout, free, reserved);
			}
		}
	}

	/* --------------------------------- send -------------------------------- */

	private async release(orderId: string, reason: string): Promise<void> {
		await this.withRetry(() => this.backend.releasePayout({ orderId, reason }));
		this.alarm("payout.released", { orderId, reason });
	}

	/** Offers with the text of a withdrawal, from the day it was ordered. */
	private findOffers(payout: PayoutOrder): Promise<SentOffer[]> {
		const since = Date.parse(payout.since) || CLOCK_SLACK_MS;
		return this.steam.findSent(payout.message, since - CLOCK_SLACK_MS);
	}

	/** Staff get the withdrawal with every offer found; the open ones are cancelled. */
	private async releaseOffers(
		payout: PayoutOrder,
		offers: SentOffer[],
		reason: string
	): Promise<void> {
		const { orderId } = payout;
		const offerIds = offers.map((o) => o.id);
		await this.withRetry(() =>
			this.backend.releasePayout({ offerIds, orderId, reason })
		);
		this.alarm("payout.released", { offerIds, orderId, reason });
		for (const offer of offers) {
			this.known.delete(offer.id);
			this.leftovers.add({
				offerId: offer.id,
				order: payout,
				ours: isOfferOf(offer, payout),
				reason,
				reported: true,
			});
		}
		await this.leftovers.run();
	}

	private async send(
		payout: PayoutOrder,
		free: OfferItem[],
		reservedAssetIds: string[]
	): Promise<void> {
		const { orderId, steamId, token } = payout;
		this.options.onWork?.();
		let earlier: SentOffer[];
		try {
			earlier = await this.findOffers(payout);
		} catch (error) {
			this.log.warn({ err: error, orderId }, "earlier offers not checked");
			await this.release(orderId, "NOT_PREPARED");
			return;
		}
		if (earlier.length > 0) {
			await this.releaseOffers(payout, earlier, "OFFER_EXISTS");
			return;
		}
		try {
			const escrow = await this.steam.escrowDays({ steamId, token });
			if (escrow.them > 0 || escrow.me > 0) {
				// The player's own trade hold gives the gems back; the bot's is for staff.
				await this.release(orderId, escrow.them > 0 ? "ESCROW" : "BOT_ESCROW");
				return;
			}
		} catch (error) {
			// No offer exists yet, but why Steam refused is for staff to see.
			this.log.warn({ err: error, orderId }, "withdrawal not prepared");
			await this.release(orderId, "NOT_PREPARED");
			return;
		}
		const chosen = choose(payout, free, reservedAssetIds);
		if (!chosen.ok) {
			await this.release(orderId, chosen.reason);
			return;
		}
		const { assetIds } = chosen;
		if (!(await this.checks.mayOffer(orderId))) {
			await this.release(orderId, "NOT_PREPARED");
			return;
		}
		let sent: { offerId: string; status: "pending" | "sent" };
		try {
			sent = await this.steam.sendItems({
				assetIds,
				message: payout.message,
				steamId,
				token,
			});
		} catch (error) {
			// It may exist all the same: recover() looks for it, nothing is resent.
			this.alarm("payout.send_unclear", {
				message: (error as Error).message,
				orderId,
			});
			return;
		} finally {
			this.options.onOffer?.();
		}
		audit(this.log, "payout.sent", {
			orderId,
			...contents(payout),
			status: sent.status,
			tradeOfferId: sent.offerId,
		});
		await this.record({
			assetIds,
			payout,
			pending: sent.status === "pending",
			tradeOfferId: sent.offerId,
		});
	}

	/**
	 * Tell the backend which offer pays the withdrawal. One it refuses is no
	 * withdrawal any more: it is reported and cancelled until it is closed. One
	 * it does not answer for stays in `unrecorded` for the next look.
	 */
	private async record(sent: UnrecordedOffer): Promise<void> {
		const { assetIds, payout, tradeOfferId } = sent;
		const { orderId } = payout;
		this.known.add(tradeOfferId);
		this.unrecorded.set(tradeOfferId, sent);
		try {
			await this.withRetry(() =>
				this.backend.payoutSent({ assetIds, orderId, tradeOfferId })
			);
			this.recorded(tradeOfferId);
		} catch (error) {
			if (isRetryable(error)) {
				throw error;
			}
			this.alarm("payout.refused", {
				code: error instanceof BackendError ? error.code : undefined,
				orderId,
				tradeOfferId,
			});
			this.known.delete(tradeOfferId);
			this.leftovers.add({
				offerId: tradeOfferId,
				order: payout,
				ours: true,
				reason: "OFFER_REFUSED",
				reported: false,
			});
			this.unrecorded.delete(tradeOfferId);
			await this.leftovers.run();
		}
	}

	/** The backend has this offer. */
	private recorded(tradeOfferId: string): void {
		const sent = this.unrecorded.get(tradeOfferId);
		this.unrecorded.delete(tradeOfferId);
		if (sent?.pending) {
			this.alarm("payout.needs_confirmation", {
				orderId: sent.payout.orderId,
				...contents(sent.payout),
				tradeOfferId,
			});
		}
	}

	/** Offers the backend did not answer for yet, by the id the bot has. */
	private async recordWaiting(): Promise<void> {
		for (const sent of this.unrecorded.values()) {
			try {
				// biome-ignore lint/performance/noAwaitInLoops: one offer at a time
				await this.record(sent);
			} catch (error) {
				const { tradeOfferId } = sent;
				this.log.warn({ err: error, tradeOfferId }, "offer not recorded yet");
			}
		}
	}

	/* -------------------------------- finish ------------------------------- */

	/** Claimed, but no offer id was recorded: did the send go through? */
	private async recover(payout: OpenPayout): Promise<void> {
		const { orderId } = payout;
		const waiting = [...this.unrecorded.values()];
		if (waiting.some((s) => s.payout.orderId === orderId)) {
			return; // it did, and the bot has the id: recordWaiting() goes on with it
		}
		const claimedAt = payout.claimedAt ? Date.parse(payout.claimedAt) : 0;
		const found = await this.findOffers(payout);
		const [offer] = found;
		if (offer && found.length === 1 && isOfferOf(offer, payout)) {
			await this.record({
				assetIds: givenAssets(payout, offer),
				payout,
				// Nobody was told yet that this one waits for the phone.
				pending: offer.state === OfferState.CreatedNeedsConfirmation,
				tradeOfferId: offer.id,
			});
			return;
		}
		if (offer) {
			this.alarm("payout.offer_mismatch", {
				offers: found.map((o) => o.id),
				orderId,
			});
			await this.releaseOffers(payout, found, "OFFER_MISMATCH");
			return;
		}
		if (this.now() - claimedAt > UNCLEAR_AFTER_MS) {
			await this.release(orderId, "SEND_UNCLEAR");
		}
	}

	private async follow(
		payout: OpenPayout,
		tradeOfferId: string
	): Promise<void> {
		const { orderId } = payout;
		this.known.add(tradeOfferId);
		this.recorded(tradeOfferId); // also when only the backend's answer was lost
		const offer = await this.steam.sentOffer(tradeOfferId);
		if (offer.state === OfferState.Accepted) {
			await this.end.settleTrade(payout, tradeOfferId);
			return;
		}
		const reason = RETURN_REASON[offer.state];
		if (reason) {
			await this.backend.settlePayout({
				orderId,
				reason,
				result: "failed",
				tradeOfferId,
			});
			audit(this.log, "payout.returned", { orderId, reason, tradeOfferId });
			return;
		}
		if (FAILED_STATES.has(offer.state)) {
			this.log.warn(
				{ orderId, state: stateName(offer.state) },
				"withdrawal offer has no clear end"
			);
			await this.release(orderId, "OFFER_INVALID");
			return;
		}
		if (offer.state === OfferState.InEscrow) {
			// It is on its way, Steam holds it.
			await this.end.reportAccepted(payout, tradeOfferId, true);
			return;
		}
		const active = offer.state === OfferState.Active;
		// Asked before staff confirm it on the phone too, not only after.
		const open = active || offer.state === OfferState.CreatedNeedsConfirmation;
		const expired =
			offer.createdAt !== null &&
			this.now() - offer.createdAt > OFFER_MAX_AGE_MS;
		if (
			expired ||
			(open && (await this.checks.refused(orderId, tradeOfferId)))
		) {
			// Settled on a later look, once Steam shows the cancelled state.
			await this.steam.cancelSentOffer(tradeOfferId);
			audit(this.log, "payout.cancelled", { expired, orderId, tradeOfferId });
			return;
		}
		if (active && !payout.active) {
			await this.backend.payoutActive({ orderId, tradeOfferId });
		}
	}
}
