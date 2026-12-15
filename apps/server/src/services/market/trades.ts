// Peer-to-peer trade offers (legacy trade_offer / trade_item: accept_offer.php,
// decline_offer.php, cancel_offer.php, check_offers.php). Sending is in
// ./trade-send.ts, trade URLs / partner checks in ./trade-partner, reads in
// ./trade-views.
import type { OfferTransition } from "@hype/contracts/market";
import { TRADE_OFFER_TTL_MS, TradeOfferModel } from "@hype/db";
import { InsufficientFunds } from "@hype/db/lib/wallet";
import { Effect } from "effect";

import { fromPromise, tryFromPromise } from "../../lib/effect/promise";
import { runPromise } from "../../lib/effect/runtime";
import { now, transaction } from "../../lib/effect/services";
import { emailTradeAccepted } from "../email/triggers";

import {
	type Actor,
	type Id,
	marketFail,
	type Session,
	toObjectId,
} from "./common";
import { executeOffer, TradeInvalid } from "./trade-execute";
import { notifyTrade } from "./trade-notify";
import { markPostTraded } from "./trade-post-offers";
import type { OfferLean } from "./trade-views";
import { transferAllowedEffect } from "./transfer-guard";

export {
	type SendOfferInput,
	sendOffer,
	sendOfferEffect,
} from "./trade-send";

/** An item of the offer is gone or a side cannot pay: the offer is voided. */
const isTradeVoiding = (
	error: unknown
): error is InsufficientFunds | TradeInvalid =>
	error instanceof TradeInvalid || error instanceof InsufficientFunds;

const NOT_FOUND_MESSAGE = "This trade offer no longer or does not exist.";
const INVALID_MESSAGE =
	"This trade offer is no longer valid due to one or more items no longer existing, or not enough money or gems on either or both sides of the trade.";

/* ------------------------------ accept / end ------------------------------ */

/** How long a repeated accept/decline/cancel of the caller's own transition reports success. */
const OWN_TRANSITION_WINDOW_MS = 15 * 60 * 1000;

/**
 * The caller made exactly this transition moments ago (a retry whose first
 * response was lost — with a fresh Idempotency-Key, e.g. after a reload):
 * answer with that transition instead of NOT_FOUND, which told the user the
 * accept failed although the items had moved (CONVENTIONS → Idempotency,
 * natural keys).
 */
const ownRecentTransition = Effect.fnUntraced(function* (
	offerId: Id,
	actor: Actor,
	side: "partnerId" | "senderId",
	status: "accepted" | "cancelled" | "declined",
	session?: Session
) {
	const at = yield* now;
	const offer = yield* fromPromise(() =>
		TradeOfferModel.findOne(
			{
				_id: toObjectId(offerId),
				endedAt: { $gte: new Date(at.getTime() - OWN_TRANSITION_WINDOW_MS) },
				[side]: actor.userId,
				status,
			},
			{ _id: 1 },
			session ? { session } : {}
		).lean<{ _id: unknown }>()
	);
	const transition: OfferTransition | null = offer
		? { id: String(offer._id), status }
		: null;
	return transition;
});

/** Validation failed: void the offer (status 5) and tell the sender. */
const voidOffer = (actor: Actor, offerId: Id) =>
	transaction((session) =>
		Effect.gen(function* () {
			const at = yield* now;
			const offer = yield* fromPromise(() =>
				TradeOfferModel.findOneAndUpdate(
					{
						_id: toObjectId(offerId),
						partnerId: actor.userId,
						status: "pending",
					},
					{ $set: { endedAt: at, status: "invalid" } },
					{ returnDocument: "after", session }
				).lean<OfferLean>()
			);
			if (offer) {
				yield* notifyTrade(
					offer,
					[offer.senderId],
					"trade.invalid",
					INVALID_MESSAGE,
					session
				);
			}
		})
	);

/** accept_offer.php — partner accepts; swaps items and currencies atomically. */
export const acceptOfferEffect = Effect.fn("market.acceptOffer")(function* (
	actor: Actor,
	offerId: Id
) {
	const accepted = transaction((session) =>
		Effect.gen(function* () {
			const at = yield* now;
			const offer = yield* fromPromise(() =>
				TradeOfferModel.findOneAndUpdate(
					{
						_id: toObjectId(offerId),
						expiresAt: { $gt: at },
						partnerId: actor.userId,
						status: "pending",
					},
					{ $set: { endedAt: at, status: "accepted" } },
					{ returnDocument: "after", session }
				).lean<OfferLean>()
			);
			if (!offer) {
				const own = yield* ownRecentTransition(
					offerId,
					actor,
					"partnerId",
					"accepted",
					session
				);
				if (own) {
					return { offer: null, transition: own };
				}
				return yield* marketFail(404, "NOT_FOUND", NOT_FOUND_MESSAGE);
			}
			// Checked at the swap, not only when the offer was sent: an offer
			// sent before a ban moves nothing after it. The refusal aborts the
			// transaction, so the offer stays pending.
			yield* transferAllowedEffect({
				actor,
				givers: [{ steamId: offer.senderSteamId, userId: offer.senderId }],
				kind: "trade",
				now: at,
				session,
			});
			yield* tryFromPromise(() => executeOffer(offer, session), isTradeVoiding);
			yield* fromPromise(() => markPostTraded(offer, session));
			yield* notifyTrade(
				offer,
				[offer.senderId],
				"trade.accepted",
				`${actor.name} has accepted your trade offer.`,
				session
			);
			const transition: OfferTransition = {
				id: String(offer._id),
				status: "accepted",
			};
			return { offer, transition };
		})
	);
	const result = yield* accepted.pipe(
		Effect.catchIf(isTradeVoiding, () =>
			Effect.andThen(
				voidOffer(actor, offerId),
				marketFail(409, "TRADE_INVALID", "This trade offer is no longer valid.")
			)
		)
	);
	// Committed, and accepted by this request (not a retry of an earlier one).
	const done = result.offer;
	if (done) {
		emailTradeAccepted({ offerId: done._id });
	}
	return result.transition;
});

export const acceptOffer = (
	actor: Actor,
	offerId: Id
): Promise<OfferTransition> => runPromise(acceptOfferEffect(actor, offerId));

/** decline_offer.php — partner declines; sender is notified. */
export const declineOfferEffect = Effect.fn("market.declineOffer")(function* (
	actor: Actor,
	offerId: Id
) {
	return yield* transaction((session) =>
		Effect.gen(function* () {
			const at = yield* now;
			const offer = yield* fromPromise(() =>
				TradeOfferModel.findOneAndUpdate(
					{
						_id: toObjectId(offerId),
						partnerId: actor.userId,
						status: "pending",
					},
					{ $set: { endedAt: at, status: "declined" } },
					{ returnDocument: "after", session }
				).lean<OfferLean>()
			);
			if (!offer) {
				const own = yield* ownRecentTransition(
					offerId,
					actor,
					"partnerId",
					"declined",
					session
				);
				if (own) {
					return own;
				}
				return yield* marketFail(404, "NOT_FOUND", NOT_FOUND_MESSAGE);
			}
			yield* notifyTrade(
				offer,
				[offer.senderId],
				"trade.declined",
				`${actor.name} has declined your trade offer.`,
				session
			);
			const transition: OfferTransition = {
				id: String(offer._id),
				status: "declined",
			};
			return transition;
		})
	);
});

export const declineOffer = (
	actor: Actor,
	offerId: Id
): Promise<OfferTransition> => runPromise(declineOfferEffect(actor, offerId));

/** cancel_offer.php — sender cancels (no notification, like legacy). */
export const cancelOfferEffect = Effect.fn("market.cancelOffer")(function* (
	actor: Actor,
	offerId: Id
) {
	const at = yield* now;
	const offer = yield* fromPromise(() =>
		TradeOfferModel.findOneAndUpdate(
			{ _id: toObjectId(offerId), senderId: actor.userId, status: "pending" },
			{ $set: { endedAt: at, status: "cancelled" } },
			{ returnDocument: "after" }
		).lean<OfferLean>()
	);
	if (!offer) {
		const own = yield* ownRecentTransition(
			offerId,
			actor,
			"senderId",
			"cancelled"
		);
		if (own) {
			return own;
		}
		return yield* marketFail(404, "NOT_FOUND", NOT_FOUND_MESSAGE);
	}
	const transition: OfferTransition = {
		id: String(offer._id),
		status: "cancelled",
	};
	return transition;
});

export const cancelOffer = (
	actor: Actor,
	offerId: Id
): Promise<OfferTransition> => runPromise(cancelOfferEffect(actor, offerId));

/** check_offers.php — expire pending offers older than 14 days; notifyEffect both sides. */
export const expireOffersEffect = Effect.fn("market.expireOffers")(function* (
	at?: Date,
	batch = 500
) {
	const cutoff = at ?? (yield* now);
	let expired = 0;
	for (;;) {
		// Batched sweep.
		const due = yield* fromPromise(() =>
			TradeOfferModel.find(
				{
					$or: [
						{ expiresAt: { $lte: cutoff } },
						// Imported rows without expiresAt: legacy rule date + 14 days.
						{
							createdAt: {
								$lte: new Date(cutoff.getTime() - TRADE_OFFER_TTL_MS),
							},
							expiresAt: null,
						},
					],
					status: "pending",
				},
				{ _id: 1 }
			)
				.limit(batch)
				.lean()
		);
		if (due.length === 0) {
			break;
		}
		for (const { _id } of due) {
			// One small transaction per offer keeps the sweep idempotent.
			yield* transaction((session) =>
				Effect.gen(function* () {
					const offer = yield* fromPromise(() =>
						TradeOfferModel.findOneAndUpdate(
							{ _id, status: "pending" },
							{ $set: { endedAt: cutoff, status: "expired" } },
							{ returnDocument: "after", session }
						).lean<OfferLean>()
					);
					if (!offer) {
						return;
					}
					expired += 1;
					yield* notifyTrade(
						offer,
						[offer.senderId, offer.partnerId],
						"trade.expired",
						"This trade offer has expired.",
						session
					);
				})
			);
		}
		if (due.length < batch) {
			break;
		}
	}
	return { expired };
});

export const expireOffers = (at = new Date(), batch = 500) =>
	runPromise(expireOffersEffect(at, batch));
