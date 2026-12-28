// The trade offer the bot sends for an order by itself. The player only
// accepts it on Steam; sending the items with the code stays as the other way
// (order-way.ts: the player picks and switches).
// Off until TRADEBOT_ORDER_OFFERS_ENABLED and the bot's own switch are on.
//
//   wanted → claim (bot, once) → sending → sent (offer id) → the player accepts
//     → claimSentOffer: the order is "accepted" with this offer, and from there
//       the same way as a code offer: bot-orders.ts, fulfil.ts
//
// An accepted offer also counts when the order was cancelled or ran out in the
// same second, up to a day after the order's end. One offer pays an order: if a
// code offer paid it as well, or it came later than that, ours becomes "extra"
// and staff look at it.
import type {
	BotOrderOfferJob,
	BotOrderOfferOpen,
} from "@hype/contracts/bot-exchange";
import {
	KeyPaymentOrderModel,
	type KeyPaymentOrderStatus,
	KeyTradeOfferModel,
	type KeyTradeOfferState,
} from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";
import { withTransaction } from "@hype/db/lib/tx";

import { isDuplicateKey } from "../commerce/errors";
import type { ClientSession } from "../commerce/types";
import { getProfileByUserId, notify } from "../commerce/users";
import { orderOffersOpen, type TradebotConfig } from "./config";
import { TradebotError, wrapError } from "./errors";
import { declineMessage } from "./messages";
import { OPEN_STATES, openOffersFull, tooManyOffers } from "./offer-limit";
import { itemsRequired, itemsText, orderTerms } from "./products";
import { needsNoOffer, type OrderLean, upsertOfferRecord } from "./records";
import { tradeTokenOf } from "./trade-hold";

/** Orders without a usable trade link that one claim may step over. */
const MAX_CLAIM_STEPS = 20;
const LIST_LIMIT = 200;
/** An accepted offer still pays an order in one of these. */
const PAYABLE: KeyPaymentOrderStatus[] = ["pending", "cancelled", "expired"];
/** After the order ran out; later its price is too old to pay by itself. */
const LATE_PAYMENT_MS = 24 * 3_600_000;
/** Accepted, but it pays nothing: what the player is told. */
const EXTRA_TITLES = {
	EXTRA_PAYMENT: "You paid twice",
	PAID_LATE: "Staff will check your payment",
};

/** Text of the Steam offer. Holds the order code, so it is unique per order. */
export const orderOfferMessage = (code: string): string =>
	`titan.tf order ${code}`;

const jobOf = (order: OrderLean): Omit<BotOrderOfferJob, "token"> => ({
	count: itemsRequired(order),
	expiresAt: order.expiresAt.toISOString(),
	give: orderTerms(order).give,
	message: orderOfferMessage(order.code),
	orderId: String(order._id),
	since: createdIsoOf(order),
	steamId: order.steamId,
});

/** The access token of the player's saved trade link, read when it is needed. */
export async function tokenFor(order: OrderLean): Promise<string | null> {
	const profile = await getProfileByUserId(order.userId);
	return tradeTokenOf(profile.tradeUrl ?? "", order.steamId);
}

/** Offers the bot must finish: still being sent, waiting for the player, or to be taken back. */
export async function listOrderOffers(
	config: TradebotConfig,
	now = new Date()
): Promise<BotOrderOfferOpen[]> {
	const orders = await KeyPaymentOrderModel.find({
		"botOffer.state": { $in: [...OPEN_STATES] },
	})
		.sort({ createdAt: 1 })
		.limit(LIST_LIMIT)
		.lean<OrderLean[]>();
	return orders.map((order) => ({
		...jobOf(order),
		cancel: needsNoOffer(order, config, now.getTime()),
		claimedAt: (order.botOffer?.claimedAt ?? order.updatedAt).toISOString(),
		state: order.botOffer?.state === "sent" ? "sent" : "sending",
		tradeOfferId: order.botOffer?.tradeOfferId ?? null,
	}));
}

/** The next order that wants an offer, taken by exactly one call. Null while switched off or at the limit. */
export async function claimOrderOffer(
	config: TradebotConfig,
	now = new Date()
): Promise<BotOrderOfferJob | null> {
	if (!orderOffersOpen(config) || (await openOffersFull(config))) {
		return null;
	}
	for (let step = 0; step < MAX_CLAIM_STEPS; step += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: one order after another until one can be sent
		const order = await KeyPaymentOrderModel.findOneAndUpdate(
			{
				"botOffer.state": "wanted",
				expiresAt: { $gt: now },
				status: "pending",
				way: { $ne: "self" },
			},
			{ $set: { "botOffer.claimedAt": now, "botOffer.state": "sending" } },
			{ returnDocument: "after", sort: { createdAt: 1 } }
		).lean<OrderLean>();
		if (!order) {
			return null;
		}
		if (await tooManyOffers(config)) {
			await KeyPaymentOrderModel.updateOne(
				{ _id: order._id, "botOffer.state": "sending" },
				{ $set: { "botOffer.state": "wanted" } }
			);
			return null;
		}
		const token = await tokenFor(order);
		if (token) {
			return { ...jobOf(order), token };
		}
		await releaseOrderOffer({
			orderId: String(order._id),
			reason: "NO_TRADE_LINK",
		});
	}
	return null;
}

/**
 * Asked right before the offer leaves: the player may have cancelled, or
 * picked the code, in the meantime.
 * Yes starts the bot's wait for an unanswered send from now on, so a
 * slow start does not shorten it.
 */
export async function orderOfferReady(
	orderId: string,
	config: TradebotConfig,
	now = new Date()
): Promise<{ ready: boolean }> {
	if (!orderOffersOpen(config)) {
		return { ready: false };
	}
	const order = await KeyPaymentOrderModel.updateOne(
		{
			_id: orderId,
			"botOffer.state": "sending",
			expiresAt: { $gt: now },
			status: "pending",
			way: { $ne: "self" },
		},
		{ $set: { "botOffer.claimedAt": now } }
	);
	return { ready: order.matchedCount === 1 };
}

/**
 * The offer is on Steam. Every number is kept, also one that is not wanted
 * (`keep: false`, the bot takes it back): if the player accepts it first, the
 * order can still be paid with it. The player is told in the same commit: a
 * number that is stored already tells nobody, so a lost notice stayed lost.
 */
export async function recordOrderOfferSent(
	input: { orderId: string; tradeOfferId: string },
	now = new Date()
): Promise<{ keep: boolean }> {
	const { orderId, tradeOfferId } = input;
	try {
		const recorded = await withTransaction(async (session) => {
			const order = await KeyPaymentOrderModel.findOneAndUpdate(
				{
					_id: orderId,
					"botOffer.offerIds": { $ne: tradeOfferId },
					"botOffer.state": { $in: ["wanted", "sending", "failed", "closed"] },
				},
				{
					$push: { "botOffer.offerIds": tradeOfferId },
					$set: {
						"botOffer.sentAt": now,
						"botOffer.state": "sent",
						"botOffer.tradeOfferId": tradeOfferId,
					},
					$unset: { "botOffer.reason": "" },
				},
				{ returnDocument: "after", session }
			).lean<OrderLean>();
			if (order?.status === "pending" && order.way !== "self") {
				await tellSent(order, session);
			}
			return order;
		});
		if (recorded) {
			return { keep: true };
		}
	} catch (error) {
		if (isDuplicateKey(error)) {
			throw wrapError(
				error,
				409,
				"OFFER_ORDER_MISMATCH",
				"This trade offer belongs to another order"
			);
		}
		throw error;
	}
	const order = await KeyPaymentOrderModel.findOneAndUpdate(
		{ _id: orderId, "botOffer.state": { $exists: true } },
		{ $addToSet: { "botOffer.offerIds": tradeOfferId } },
		{ returnDocument: "after" }
	).lean<OrderLean>();
	if (!order) {
		throw new TradebotError(404, "ORDER_NOT_FOUND", "Order not found");
	}
	return { keep: order.botOffer?.tradeOfferId === tradeOfferId };
}

async function tellSent(
	order: OrderLean,
	session: ClientSession
): Promise<void> {
	const items = itemsText(orderTerms(order).give, itemsRequired(order));
	await notify(
		{
			message: `The bot sent you a Steam trade offer for ${items}. Accept it on Steam to finish your order.`,
			payload: { href: "/bank", orderId: String(order._id) },
			recipientId: order.userId,
			title: "Accept the trade offer",
			type: "tradebot.offer",
		},
		session
	);
}

/**
 * The bot made no offer (no number), or its offer is gone without a payment.
 * In one commit with the notice: asked again, there is nothing left to release.
 */
export async function releaseOrderOffer(input: {
	orderId: string;
	reason: string;
	tradeOfferId?: string | undefined;
}): Promise<{ released: boolean }> {
	const { orderId, reason, tradeOfferId } = input;
	return await withTransaction(async (session) => {
		const order = await KeyPaymentOrderModel.findOneAndUpdate(
			tradeOfferId
				? {
						_id: orderId,
						"botOffer.state": "sent",
						"botOffer.tradeOfferId": tradeOfferId,
					}
				: { _id: orderId, "botOffer.state": "sending" },
			{
				$set: {
					"botOffer.reason": reason,
					"botOffer.state": tradeOfferId ? "closed" : "failed",
				},
			},
			{ returnDocument: "after", session }
		).lean<OrderLean>();
		const waiting = order?.status === "pending" && order.way !== "self";
		if (order && waiting && !tradeOfferId) {
			await notify(
				{
					message: `The bot could not send a trade offer: ${declineMessage(reason)}`,
					payload: { href: "/bank", orderId, reason },
					recipientId: order.userId,
					title: "No trade offer yet",
					type: "tradebot.offer",
				},
				session
			);
		}
		return { released: Boolean(order) };
	});
}

/**
 *   claimed   the order is paid with this offer (also when asked again)
 *   wait      another offer holds the order: ask again when that one is settled
 *   extra     the order was paid another way, or ran out long ago: for staff
 *   released  Steam already undid this trade
 */
export type SentOfferClaim = "claimed" | "wait" | "extra" | "released";

/** The player accepted an offer the bot sent. */
export function claimSentOffer(
	input: { orderId: string; tradeOfferId: string },
	now = new Date()
): Promise<{ result: SentOfferClaim }> {
	return withTransaction(async (session) => {
		const { orderId, tradeOfferId } = input;
		const order = await KeyPaymentOrderModel.findOne(
			{ _id: orderId, "botOffer.offerIds": tradeOfferId },
			null,
			{ session }
		).lean<OrderLean>();
		if (!order) {
			throw new TradebotError(
				404,
				"OFFER_NOT_FOUND",
				"The bot did not send this offer for this order"
			);
		}
		const record = await KeyTradeOfferModel.findOne({ tradeOfferId }, "state", {
			session,
		}).lean<{ state: KeyTradeOfferState }>();
		if (record?.state === "released") {
			return { result: "released" };
		}
		if (order.tradeOfferId === tradeOfferId) {
			return { result: "claimed" };
		}
		if (order.status === "accepted" || order.status === "held") {
			return { result: "wait" };
		}
		if (!PAYABLE.includes(order.status)) {
			// "failed" = staff closed it, so this need not be a second payment.
			const reason = order.status === "failed" ? "PAID_LATE" : "EXTRA_PAYMENT";
			await markExtra(order, tradeOfferId, reason, session);
			return { result: "extra" };
		}
		if (now.getTime() > order.expiresAt.getTime() + LATE_PAYMENT_MS) {
			await markExtra(order, tradeOfferId, "PAID_LATE", session);
			return { result: "extra" };
		}
		// `open` stays as it is: a player may have another open order by now.
		const updated = await KeyPaymentOrderModel.updateOne(
			{ _id: order._id, status: order.status },
			{
				$set: {
					acceptedAt: now,
					"botOffer.state": "closed",
					"botOffer.tradeOfferId": tradeOfferId,
					status: "accepted",
					tradeOfferId,
				},
				$unset: { "botOffer.reason": "" },
			},
			{ session }
		);
		if (updated.modifiedCount !== 1) {
			throw new TradebotError(409, "ORDER_CHANGED", "Order changed, retry");
		}
		await upsertOfferRecord(
			{
				itemsToGive: 0,
				itemsToReceive: itemsRequired(order),
				orderId: order._id,
				partner: order.steamId,
				state: "claimed",
				tradeOfferId,
				userId: order.userId,
			},
			session
		);
		return { result: "claimed" };
	});
}

/** Accepted, but it does not pay the order: kept for staff, told to the player once. */
async function markExtra(
	order: OrderLean,
	tradeOfferId: string,
	reason: keyof typeof EXTRA_TITLES,
	session: ClientSession
): Promise<void> {
	const { botOffer } = order;
	if (botOffer?.state === "extra" && botOffer.tradeOfferId === tradeOfferId) {
		return;
	}
	await KeyPaymentOrderModel.updateOne(
		{ _id: order._id },
		{
			$set: {
				"botOffer.reason": reason,
				"botOffer.state": "extra",
				"botOffer.tradeOfferId": tradeOfferId,
			},
		},
		{ session }
	);
	await upsertOfferRecord(
		{
			itemsToGive: 0,
			itemsToReceive: itemsRequired(order),
			orderId: order._id,
			partner: order.steamId,
			reason,
			state: "held",
			tradeOfferId,
			userId: order.userId,
		},
		session
	);
	await notify(
		{
			message: declineMessage(reason),
			payload: { href: "/bank", orderId: String(order._id), reason },
			recipientId: order.userId,
			title: EXTRA_TITLES[reason],
			type: "tradebot.offer",
		},
		session
	);
}

/** The order an offer number belongs to, for the bot's check of its own sent offers. */
export async function orderOfOffer(
	tradeOfferId: string
): Promise<{ orderId: string | null }> {
	const order = await KeyPaymentOrderModel.findOne(
		{ "botOffer.offerIds": tradeOfferId },
		"_id"
	).lean<Pick<OrderLean, "_id">>();
	return { orderId: order ? String(order._id) : null };
}
