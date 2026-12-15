// Donations mode (TRADEBOT_MODE=donations): every received offer in which the
// bot gives nothing and gets at least one item is accepted, from anyone, with
// any items. No backend, no order codes. Offers that ask the bot for items are
// declined, never accepted (SteamBot.accept refuses them as well), and the bot
// never confirms anything: a confirmation request is left alone and alerted.
import type { Logger } from "pino";

import { sleep as realSleep } from "./backoff";
import { audit } from "./logger";
import type { AlertFn, SteamPort } from "./processor";
import { type OfferItem, type OfferSnapshot, OfferState } from "./validator";

export type DonationOutcome =
	| "accepted"
	| "declined"
	| "error"
	| "ignored"
	| "pending";

/** Item names in audit lines (the count is always logged). */
const MAX_LOGGED_ITEMS = 20;
const RETRY_MS = 60_000;

const itemName = (i: OfferItem): string =>
	`${i.appid}/${i.contextid} ${i.market_hash_name ?? `asset ${i.assetid}`}`;

export class DonationProcessor {
	private readonly steam: Pick<SteamPort, "accept" | "decline" | "getOffer">;
	private readonly log: Logger;
	private readonly alertFn: AlertFn;
	private readonly now: () => number;
	private readonly inflight = new Map<string, Promise<DonationOutcome>>();
	/** Offers to skip until the given time (finished offers: forever). */
	private readonly cooldown = new Map<string, number>();
	private stopped = false;

	constructor(options: {
		alert?: AlertFn;
		logger: Logger;
		now?: () => number;
		steam: Pick<SteamPort, "accept" | "decline" | "getOffer">;
	}) {
		this.steam = options.steam;
		this.log = options.logger;
		this.now = options.now ?? Date.now;
		this.alertFn =
			options.alert ??
			(() => {
				// no alert sink configured: audit log only
			});
	}

	private isStopped(): boolean {
		return this.stopped;
	}

	get busy(): number {
		return this.inflight.size;
	}

	async stop(timeoutMs = 20_000): Promise<void> {
		this.stopped = true;
		await Promise.race([
			Promise.allSettled([...this.inflight.values()]),
			realSleep(timeoutMs),
		]);
	}

	/** Entry point for newOffer events and poll sweeps. Never throws. */
	handle(offer: OfferSnapshot): Promise<DonationOutcome> {
		const existing = this.inflight.get(offer.id);
		if (existing) {
			return existing;
		}
		const until = this.cooldown.get(offer.id);
		if (this.isStopped() || (until && until > this.now())) {
			return Promise.resolve("ignored");
		}
		const run = this.process(offer)
			.catch((error: unknown) => {
				this.log.error(
					{ err: error, tradeOfferId: offer.id },
					"donation processing failed"
				);
				this.cooldown.set(offer.id, this.now() + RETRY_MS);
				return "error" as const;
			})
			.finally(() => this.inflight.delete(offer.id));
		this.inflight.set(offer.id, run);
		return run;
	}

	/** Poll sweep over received offers (catches offers whose newOffer was missed). */
	async sweep(offers: OfferSnapshot[]): Promise<void> {
		for (const offer of offers) {
			if (offer.state === OfferState.Active && !offer.isOurOffer) {
				// biome-ignore lint/performance/noAwaitInLoops: one offer at a time (Steam rate limits)
				await this.handle(offer);
			}
		}
	}

	private finish(offerId: string): void {
		this.cooldown.set(offerId, Number.POSITIVE_INFINITY);
	}

	private async process(offer: OfferSnapshot): Promise<DonationOutcome> {
		const ctx = { partner: offer.partner, tradeOfferId: offer.id };
		if (offer.isOurOffer || offer.state !== OfferState.Active) {
			return "ignored";
		}
		if (offer.itemsToGive.length > 0 || offer.itemsToReceive.length === 0) {
			const reason = offer.itemsToGive.length > 0 ? "GIVES_ITEMS" : "NO_ITEMS";
			await this.steam.decline(offer.id);
			this.finish(offer.id);
			audit(this.log, "offer.declined", {
				...ctx,
				detail:
					reason === "GIVES_ITEMS"
						? `${offer.itemsToGive.length} item(s) requested`
						: undefined,
				reason,
			});
			return "declined";
		}
		const items = offer.itemsToReceive;
		const fields = {
			...ctx,
			itemCount: items.length,
			items: items.slice(0, MAX_LOGGED_ITEMS).map(itemName),
		};
		let result: "accepted" | "pending" | "escrow";
		try {
			result = await this.steam.accept(offer.id);
		} catch (error) {
			// Steam often reports an error for an accept that went through.
			const fresh = await this.steam.getOffer(offer.id).catch(() => null);
			if (fresh?.state === OfferState.Accepted) {
				result = "accepted";
			} else if (fresh && fresh.state !== OfferState.Active) {
				this.finish(offer.id);
				this.log.info(
					{ ...ctx, state: fresh.state },
					"donation offer is no longer active"
				);
				return "ignored";
			} else {
				this.cooldown.set(offer.id, this.now() + RETRY_MS);
				this.log.warn(
					{ ...ctx, err: error },
					"accepting the donation failed; retrying on a later poll"
				);
				return "error";
			}
		}
		this.finish(offer.id);
		if (result === "pending") {
			// Receiving needs no confirmation: Steam asking for one is an anomaly.
			audit(this.log, "offer.donation_needs_confirmation", {
				...fields,
				alert: true,
			});
			this.alertFn("offer.donation_needs_confirmation", fields);
			return "pending";
		}
		audit(this.log, "offer.donation_accepted", {
			...fields,
			escrow: result === "escrow",
		});
		return "accepted";
	}
}
