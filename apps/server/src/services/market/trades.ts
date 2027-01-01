// Peer-to-peer trade offers (legacy trade_offer / trade_item: accept_offer.php,
// decline_offer.php, cancel_offer.php, check_offers.php). Sending is in
// ./trade-send.ts, trade URLs / partner checks in ./trade-partner, reads in
// ./trade-views.
import type { OfferTransition } from "@hype/contracts/market";
import { fullCents, fullNumber } from "@hype/contracts/number-format";
import { TRADE_OFFER_TTL_MS, TradeOfferModel } from "@hype/db";
import { InsufficientFunds } from "@hype/db/lib/wallet";
import { Effect } from "effect";

import { fromPromise, tryFromPromise } from "../../lib/effect/promise";
import { runPromise } from "../../lib/effect/runtime";
import { now, transaction } from "../../lib/effect/services";
import { emailTradeAccepted } from "../email/triggers";
import { eitherBlocked } from "../social/block-checks";

import {
	type Actor,
	type Id,
	isMarketError,
	marketFail,
	type Session,
	toObjectId,
} from "./common";
import { assertOfferGuild } from "./guild-posts";
import { endedMessage } from "./trade-ended";
import {
	executeOffer,
	PartnerShort,
	TradeInvalid,
	TradeItemChanged,
	TradeLooksDifferent,
} from "./trade-execute";
import { notifyTrade } from "./trade-notify";
import { markPostTraded } from "./trade-post-offers";
import {
	assertTradeTax,
	isTradeTaxChanged,
	senderLoses,
	type TradeTaxChanged,
	taxChangedMessage,
	taxEndedMessage,
} from "./trade-tax";
import type { OfferLean } from "./trade-views";
import { transferAllowedEffect } from "./transfer-guard";

export {
	type SendOfferInput,
	sendOffer,
	sendOfferEffect,
} from "./trade-send";

/**
 * The offer cannot go through now. It is voided, except when only the player
 * who accepts is short (`PartnerShort`).
 */
const isTradeVoiding = (
	error: unknown
): error is InsufficientFunds | TradeInvalid =>
	error instanceof TradeInvalid || error instanceof InsufficientFunds;

const looksDifferent = (error: unknown): error is TradeLooksDifferent =>
	error instanceof TradeLooksDifferent;

const isSwapRefusal = (
	error: unknown
): error is InsufficientFunds | TradeInvalid | TradeLooksDifferent =>
	isTradeVoiding(error) || looksDifferent(error);

const LOOKS_DIFFERENT_MESSAGE =
	"An item in this trade offer changed after you opened it. Nothing has moved. Look at the offer again and accept it if you still want it.";
const BLOCKED_MESSAGE =
	"You can't accept this trade offer: one of you has blocked the other.";
const INVALID_MESSAGE =
	"This trade offer is no longer valid due to one or more items no longer existing, or not enough money or gems on either or both sides of the trade.";

/** Why the offer ended: for its sender, and for the player who accepted. */
const endedWords = (error: Error) =>
	error instanceof TradeItemChanged
		? {
				partner:
					"An item in this trade offer changed after it was sent, so the offer ended and nothing was traded.",
				sender:
					"This trade offer ended because an item in it changed after it was sent. Nothing was traded. Look at the item and send a new offer if you still want it.",
			}
		: {
				partner: "This trade offer is no longer valid.",
				sender: INVALID_MESSAGE,
			};

/** Tells the player who accepts what the offer costs them. */
const partnerShort = ({ currency, required }: PartnerShort) => {
	const amount =
		currency === "credits" ? fullCents(required) : fullNumber(required);
	return marketFail(
		400,
		"INSUFFICIENT_FUNDS",
		`You need ${amount} ${currency} for this trade, which is more than you have. The offer stays open.`,
		{ currency, required }
	);
};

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

/** The offer is not open any more: refuse, and say what happened to it. */
const offerEnded = Effect.fnUntraced(function* (
	offerId: Id,
	actor: Actor,
	session?: Session
) {
	const at = yield* now;
	const message = yield* fromPromise(() =>
		endedMessage(offerId, actor.userId, at, session)
	);
	return yield* marketFail(404, "NOT_FOUND", message);
});

/** The offer cannot go through: void it (status 5) and tell the sender why. */
const voidOffer = (actor: Actor, offerId: Id, message = INVALID_MESSAGE) =>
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
					message,
					session
				);
			}
		})
	);

/**
 * The trade tax changed since the offer was sent (#147). The offer takes the
 * new percent and stays open, so the partner can accept the new numbers. Only
 * when the sender would get less than they agreed to does it end.
 */
const repriceOffer = (actor: Actor, offerId: Id, change: TradeTaxChanged) =>
	senderLoses(change)
		? voidOffer(actor, offerId, taxEndedMessage(change.percent))
		: fromPromise(() =>
				TradeOfferModel.updateOne(
					{
						_id: toObjectId(offerId),
						partnerId: actor.userId,
						status: "pending",
					},
					{ $set: { taxPercent: change.percent } }
				)
			);

/**
 * accept_offer.php — partner accepts; swaps items and currencies atomically.
 * `seenTax` is the trade tax the partner saw on the offer, in percent, and
 * `seenLooks` how the items they get looked (./trade-seen.ts). Without them
 * it is how the items looked when the partner last got the offer.
 */
export const acceptOfferEffect = Effect.fn("market.acceptOffer")(function* (
	actor: Actor,
	offerId: Id,
	seenTax = 0,
	seenLooks?: Record<string, string>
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
				return yield* offerEnded(offerId, actor, session);
			}
			// A block since the offer was sent stops it too (#4309). Like the
			// check below, the refusal leaves the offer pending.
			if (
				yield* fromPromise(() => eitherBlocked(offer.senderId, offer.partnerId))
			) {
				return yield* marketFail(403, "BLOCKED", BLOCKED_MESSAGE);
			}
			// So does a guild-only post whose guild one of them left (#6340).
			yield* tryFromPromise(
				() => assertOfferGuild(offer, session),
				isMarketError
			);
			// Checked at the swap, not only when the offer was sent: an offer
			// sent before a ban moves nothing after it. The refusal aborts the
			// transaction, so the offer stays pending.
			const sender = { steamId: offer.senderSteamId, userId: offer.senderId };
			yield* transferAllowedEffect({
				actor,
				creditsFrom: [
					...((offer.money ?? 0) > 0 ? [sender] : []),
					...((offer.partnerMoney ?? 0) > 0 ? [actor] : []),
				],
				givers: [sender],
				kind: "trade",
				now: at,
				session,
			});
			yield* tryFromPromise(
				() => assertTradeTax(offer, seenTax, session),
				isTradeTaxChanged
			);
			yield* tryFromPromise(
				() =>
					executeOffer(
						offer,
						session,
						seenLooks ?? offer.shownLooks ?? undefined
					),
				isSwapRefusal
			);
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
		// These two first: to TypeScript they are also a TradeInvalid (a plain
		// Error), so after the other catch their type would be gone.
		Effect.catchIf(looksDifferent, () =>
			marketFail(409, "OFFER_CHANGED", LOOKS_DIFFERENT_MESSAGE)
		),
		Effect.catchIf(isTradeTaxChanged, (change) =>
			Effect.andThen(
				repriceOffer(actor, offerId, change),
				marketFail(409, "TRADE_TAX_CHANGED", taxChangedMessage(change))
			)
		),
		Effect.catchIf(isTradeVoiding, (error) =>
			error instanceof PartnerShort
				? partnerShort(error)
				: Effect.andThen(
						voidOffer(actor, offerId, endedWords(error).sender),
						marketFail(409, "TRADE_INVALID", endedWords(error).partner)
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
	offerId: Id,
	seenTax = 0,
	seenLooks?: Record<string, string>
): Promise<OfferTransition> =>
	runPromise(acceptOfferEffect(actor, offerId, seenTax, seenLooks));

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
				return yield* offerEnded(offerId, actor, session);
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
		return yield* offerEnded(offerId, actor);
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
