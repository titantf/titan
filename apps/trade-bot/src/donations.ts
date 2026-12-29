// Donations: an offer that gives the bot items and names no order. The backend
// decides (a mistyped code or an unpaid order is no gift) and records the gift
// before the bot accepts, so a bot that stops halfway finds it again:
//
//   decide ─► accept ─► Accepted AND exchange Complete ─► complete
//                                   └─ failed on Steam ─► release
//
// A gift never pays for anything. Offers that ask the bot for an item never get
// here, and SteamBot.accept refuses them as well.
import type { Logger } from "pino";

import { BackendError, isRetryable } from "./backend";
import { retry } from "./backoff";
import type {
	DonationBackend,
	DonationDecision,
	DonationOffer,
} from "./donation-backend";
import { audit } from "./logger";
import {
	FAILED_STATES,
	type SteamPort,
	stateName,
	type TradeExchange,
	type TradeWaitDeps,
	waitForTrade,
} from "./trade-wait";
import {
	botItemOf,
	type OfferItem,
	type OfferSnapshot,
	OfferState,
} from "./validator";

export type DonationOutcome =
	| "donated"
	| "error"
	| "ignored"
	| "pending"
	| "released";

/** Most items the backend takes for one offer. */
const MAX_ITEMS = 1000;
/** Item names in audit lines (the count is always logged). */
const MAX_LOGGED_ITEMS = 20;

const itemName = (i: OfferItem): string =>
	i.market_hash_name?.trim().slice(0, 200) || `asset ${i.assetid}`;

const toDonation = (offer: OfferSnapshot): DonationOffer => ({
	items: offer.itemsToReceive.slice(0, MAX_ITEMS).map((i) => ({
		assetId: String(i.assetid),
		kind: botItemOf(i) ?? "other",
		name: itemName(i),
	})),
	message: offer.message.slice(0, 1000),
	partner: offer.partner,
	...(offer.createdAt
		? { sentAt: new Date(offer.createdAt).toISOString() }
		: {}),
	tradeOfferId: offer.id,
});

export interface DonationDeps extends TradeWaitDeps {
	acceptWaitMs: number;
	alarm: (event: string, fields: Record<string, unknown>) => void;
	attempts: number;
	backend: DonationBackend;
	log: Logger;
	retryMaxMs: number;
	steam: SteamPort;
}

export class Donations {
	private readonly deps: DonationDeps;

	constructor(deps: DonationDeps) {
		this.deps = deps;
	}

	/** The backend's word on an offer; "done" when the offer is somebody's order. */
	async decide(offer: OfferSnapshot): Promise<DonationDecision> {
		try {
			return await this.deps.backend.decideDonation(toDonation(offer));
		} catch (error) {
			if (
				error instanceof BackendError &&
				error.code === "OFFER_ALREADY_PROCESSED"
			) {
				return { action: "done" };
			}
			throw error;
		}
	}

	/** Accept a gift the backend said yes to, and follow it to the end. */
	async accept(offer: OfferSnapshot): Promise<DonationOutcome> {
		const { alarm, log, steam } = this.deps;
		const ctx = { partner: offer.partner, tradeOfferId: offer.id };
		const items = offer.itemsToReceive;
		let status: "accepted" | "escrow" | "pending" | "unknown";
		try {
			status = await steam.accept(offer.id);
		} catch (error) {
			// Steam often errors although the accept went through: trust the offer state.
			const fresh = await steam.getOffer(offer.id).catch(() => null);
			if (!fresh || fresh.state === OfferState.Active) {
				throw error; // not accepted: the caller tries again on a later poll
			}
			status = "unknown";
		}
		if (status === "pending") {
			// Receiving needs no confirmation and the bot never gives one.
			alarm("offer.donation_needs_confirmation", ctx);
			await steam.decline(offer.id).catch((error: unknown) => {
				log.warn({ ...ctx, err: error }, "cancel after confirmation failed");
			});
			return this.release(offer.id, "CONFIRMATION_REQUIRED", "confirmation");
		}
		audit(log, "offer.donation_accepted", {
			...ctx,
			itemCount: items.length,
			items: items
				.slice(0, MAX_LOGGED_ITEMS)
				.map((i) => `${i.appid}/${i.contextid} ${itemName(i)}`),
			status,
		});
		return this.finish(offer.id, this.deps.acceptWaitMs);
	}

	/** Report the trade behind an accepted gift. */
	async finish(tradeOfferId: string, waitMs: number): Promise<DonationOutcome> {
		const trade = await waitForTrade(this.deps, tradeOfferId, waitMs);
		if (trade.result === "pending") {
			return "pending"; // reconcile() follows it
		}
		if (trade.result === "failed") {
			return this.release(tradeOfferId, "STEAM_FAILED", trade.why);
		}
		return this.complete(tradeOfferId, trade.exchange);
	}

	private async complete(
		tradeOfferId: string,
		exchange: TradeExchange
	): Promise<DonationOutcome> {
		const { alarm, attempts, backend, log } = this.deps;
		const ctx = { tradeId: exchange.tradeId, tradeOfferId };
		try {
			const { duplicate } = await retry(
				() =>
					backend.completeDonation({
						receivedAt: new Date(this.deps.now()).toISOString(),
						tradeId: exchange.tradeId,
						tradeOfferId,
						tradeStatus: exchange.status,
					}),
				{
					attempts,
					baseMs: this.deps.retryBaseMs,
					maxMs: this.deps.retryMaxMs,
					shouldRetry: isRetryable,
					sleep: this.deps.sleep,
				}
			);
			audit(log, "offer.donation_received", {
				...ctx,
				duplicate,
				itemCount: exchange.received.length,
			});
			return "donated";
		} catch (error) {
			if (isRetryable(error)) {
				log.error({ ...ctx, err: error }, "donation not recorded yet");
				return "pending";
			}
			alarm("offer.donation_rejected", {
				...ctx,
				code: (error as BackendError).code,
			});
			return "error";
		}
	}

	private async release(
		tradeOfferId: string,
		reason: string,
		why: string
	): Promise<DonationOutcome> {
		await this.deps.backend.releaseDonation({ reason, tradeOfferId });
		audit(this.deps.log, "offer.donation_released", {
			reason,
			state: why,
			tradeOfferId,
		});
		return "released";
	}

	/**
	 * Gifts the backend still waits for (after a restart, a trade hold or an
	 * outage). `active` handles an offer that was never accepted.
	 */
	async reconcile(hooks: {
		active: (offer: OfferSnapshot) => Promise<unknown>;
		isBusy: (tradeOfferId: string) => boolean;
	}): Promise<void> {
		const { backend, isStopped, log, steam } = this.deps;
		for (const { tradeOfferId } of await backend.pendingDonations()) {
			if (isStopped()) {
				return;
			}
			if (hooks.isBusy(tradeOfferId)) {
				continue;
			}
			try {
				// biome-ignore lint/performance/noAwaitInLoops: one offer at a time (Steam rate limits)
				const offer = await steam.getOffer(tradeOfferId);
				if (offer.state === OfferState.Accepted) {
					await this.finish(tradeOfferId, 0);
				} else if (offer.state === OfferState.Active) {
					await hooks.active(offer);
				} else if (FAILED_STATES.has(offer.state)) {
					await this.release(
						tradeOfferId,
						"STEAM_FAILED",
						stateName(offer.state)
					);
				}
			} catch (error) {
				log.warn({ err: error, tradeOfferId }, "donation check failed");
			}
		}
	}
}
