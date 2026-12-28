// Orders paid by trade offer, the bot's side: match an offer to an order,
// claim it before accepting, release it when the trade fails, and record every
// decline with its reason.

import type { BotItem } from "@hype/contracts/bot-exchange";
import {
	KeyPaymentOrderModel,
	type KeyPaymentOrderStatus,
	KeyTradeOfferModel,
	type KeyTradeOfferState,
} from "@hype/db";
import { isoOrNull } from "@hype/db/lib/created-at";
import { withTransaction } from "@hype/db/lib/tx";

import type { ClientSession, ObjectId } from "../commerce/types";
import { notify } from "../commerce/users";
import { isOrderCode } from "./code";
import { ORDER_GRACE_MS } from "./config";
import { TradebotError } from "./errors";
import { declineMessage } from "./messages";
import { itemsRequired, orderTerms } from "./products";
import { type OrderLean, upsertOfferRecord } from "./records";

export type MatchFailure =
	| "ORDER_NOT_FOUND"
	| "PARTNER_MISMATCH"
	| "ORDER_EXPIRED"
	| "ORDER_NOT_PENDING"
	| "ORDER_CANCELLED"
	| "ORDER_ALREADY_PAID"
	| "ORDER_HELD";

export type MatchResult =
	| {
			ok: true;
			order: {
				code: string;
				/** How many items of the kind `give` the offer must hold. */
				count: number;
				expiresAt: string;
				give: BotItem;
				id: string;
				keysRequired: number;
				months: number;
				status: KeyPaymentOrderStatus;
				steamId: string;
				tradeOfferId: string | null;
				userId: string;
			};
	  }
	| {
			ok: false;
			/** Set when the order exists and belongs to the partner (decline feedback). */
			orderId?: string;
			reason: MatchFailure;
	  };

const CLOSED_REASON: Partial<Record<KeyPaymentOrderStatus, MatchFailure>> = {
	cancelled: "ORDER_CANCELLED",
	expired: "ORDER_EXPIRED",
	failed: "ORDER_NOT_PENDING",
	fulfilled: "ORDER_ALREADY_PAID",
	held: "ORDER_HELD",
};

/** Order for (partner, code): must be pending (or accepted by this flow), unexpired and belong to `partner`. */
export async function matchOrder(
	partner: string,
	code: string,
	now = new Date()
): Promise<MatchResult> {
	const order = await KeyPaymentOrderModel.findOne({
		code,
	}).lean<OrderLean>();
	if (!order) {
		return { ok: false, reason: "ORDER_NOT_FOUND" };
	}
	if (order.steamId !== partner) {
		// never reveal someone else's order id
		return { ok: false, reason: "PARTNER_MISMATCH" };
	}
	const orderId = String(order._id);
	const closed = CLOSED_REASON[order.status];
	if (closed) {
		return { ok: false, orderId, reason: closed };
	}
	if (
		order.status === "pending" &&
		order.expiresAt.getTime() + ORDER_GRACE_MS < now.getTime()
	) {
		return { ok: false, orderId, reason: "ORDER_EXPIRED" };
	}
	return {
		ok: true,
		order: {
			code: order.code,
			count: itemsRequired(order),
			expiresAt: order.expiresAt.toISOString(),
			give: orderTerms(order).give,
			id: orderId,
			keysRequired: order.keysRequired,
			months: order.months,
			status: order.status,
			steamId: order.steamId,
			tradeOfferId: order.tradeOfferId ?? null,
			userId: String(order.userId),
		},
	};
}

/**
 * Reserve a pending order for a trade offer before the bot accepts it
 * (persists the processed offer id). Idempotent for the same offer.
 */
export function claimOrder(
	input: { orderId: string; partner: string; tradeOfferId: string },
	now = new Date()
) {
	return withTransaction(async (session) => {
		const processed = await KeyTradeOfferModel.findOne(
			{ tradeOfferId: input.tradeOfferId },
			"state orderId",
			{ session }
		).lean<{ orderId?: ObjectId; state: KeyTradeOfferState }>();
		if (
			processed &&
			(processed.state === "declined" ||
				processed.state === "released" ||
				processed.state === "held" ||
				(processed.orderId && String(processed.orderId) !== input.orderId))
		) {
			throw new TradebotError(
				409,
				"OFFER_ALREADY_PROCESSED",
				`Offer already ${processed.state}`
			);
		}
		let order = await KeyPaymentOrderModel.findOneAndUpdate(
			{
				_id: input.orderId,
				expiresAt: { $gt: new Date(now.getTime() - ORDER_GRACE_MS) },
				status: "pending",
				steamId: input.partner,
			},
			{
				$set: {
					acceptedAt: now,
					status: "accepted",
					tradeOfferId: input.tradeOfferId,
				},
			},
			{ returnDocument: "after", session }
		).lean<OrderLean>();
		if (!order) {
			const existing = await KeyPaymentOrderModel.findById(
				input.orderId,
				null,
				{
					session,
				}
			).lean<OrderLean>();
			if (
				existing &&
				existing.tradeOfferId === input.tradeOfferId &&
				(existing.status === "accepted" || existing.status === "fulfilled")
			) {
				order = existing; // retry of the same claim
			} else {
				throw new TradebotError(
					409,
					"ORDER_NOT_CLAIMABLE",
					"Order is not pending for this partner"
				);
			}
		}
		await upsertOfferRecord(
			{
				orderId: order._id,
				partner: input.partner,
				state: order.status === "fulfilled" ? "fulfilled" : "claimed",
				tradeOfferId: input.tradeOfferId,
				userId: order.userId,
			},
			session
		);
		return {
			count: itemsRequired(order),
			give: orderTerms(order).give,
			keysRequired: order.keysRequired,
			status: order.status,
		};
	});
}

/** The accepted (or held) offer did not complete on Steam: re-open (or expire) the order. */
export async function releaseOrder(
	input: { orderId: string; reason: string; tradeOfferId: string },
	now = new Date()
) {
	const result = await withTransaction(async (session) => {
		const order = await KeyPaymentOrderModel.findOne(
			{
				_id: input.orderId,
				status: { $in: ["accepted", "held"] },
				tradeOfferId: input.tradeOfferId,
			},
			null,
			{ session }
		).lean<OrderLean>();
		if (!order) {
			return null;
		}
		// A cancelled order the player still paid stays cancelled when the trade fails.
		const stillValid =
			!order.cancelledAt &&
			order.expiresAt.getTime() + ORDER_GRACE_MS > now.getTime();
		const closed = order.cancelledAt ? "cancelled" : "expired";
		const status = stillValid ? "pending" : closed;
		await KeyPaymentOrderModel.updateOne(
			{ _id: order._id, status: order.status },
			{
				$set: {
					lastDecline: {
						at: now,
						kind: "released",
						reason: input.reason,
						tradeOfferId: input.tradeOfferId,
					},
					...(order.botOffer?.offerIds?.includes(input.tradeOfferId)
						? { "botOffer.reason": input.reason }
						: {}),
					status,
				},
				$unset: stillValid
					? { acceptedAt: "", tradeOfferId: "" }
					: { acceptedAt: "", open: "", tradeOfferId: "" },
			},
			{ session }
		);
		await upsertOfferRecord(
			{
				orderId: order._id,
				partner: order.steamId,
				reason: input.reason,
				state: "released",
				tradeOfferId: input.tradeOfferId,
				userId: order.userId,
			},
			session
		);
		await notify(
			{
				message: `Your trade with the bot did not complete: ${declineMessage(input.reason)}${stillValid ? " Your order is still open, you can send a new offer." : ""}`,
				payload: {
					href: "/bank",
					orderId: String(order._id),
					reason: input.reason,
				},
				recipientId: order.userId,
				title: "Trade did not complete",
				type: "tradebot.released",
			},
			session
		);
		return status;
	});
	return result === null
		? { released: false }
		: { released: true, status: result };
}

export interface DeclineInput {
	code?: string | undefined;
	itemsToGive?: number | undefined;
	itemsToReceive?: number | undefined;
	orderId?: string | undefined;
	partner: string;
	reason: string;
	state?: "declined" | "held" | undefined;
	tradeOfferId: string;
}

/**
 * The payer's order for a declined offer: by id (matched), else by the code
 * in the message, else the partner's open order (offer without a code).
 */
function resolveDeclineOrder(input: DeclineInput, session: ClientSession) {
	if (input.orderId) {
		return KeyPaymentOrderModel.findOne(
			{ _id: input.orderId, steamId: input.partner },
			null,
			{ session }
		).lean<OrderLean>();
	}
	if (input.code && isOrderCode(input.code)) {
		return KeyPaymentOrderModel.findOne(
			{ code: input.code, steamId: input.partner },
			null,
			{ session }
		).lean<OrderLean>();
	}
	if (input.code) {
		return Promise.resolve(null);
	}
	return KeyPaymentOrderModel.findOne(
		{ open: true, steamId: input.partner },
		null,
		{ session }
	)
		.sort({ createdAt: -1 })
		.lean<OrderLean>();
}

/** Hold the order for a held offer; null when the order is not pending (offer must be declined). */
async function holdOrder(
	order: OrderLean,
	input: DeclineInput,
	now: Date,
	session: ClientSession
): Promise<boolean> {
	if (order.status === "held" && order.tradeOfferId === input.tradeOfferId) {
		return true;
	}
	const held = await KeyPaymentOrderModel.findOneAndUpdate(
		{ _id: order._id, status: "pending" },
		{
			$set: {
				lastDecline: {
					at: now,
					kind: "held",
					reason: input.reason,
					tradeOfferId: input.tradeOfferId,
				},
				status: "held",
				tradeOfferId: input.tradeOfferId,
			},
		},
		{ returnDocument: "after", session }
	).lean<OrderLean>();
	return Boolean(held);
}

/**
 * Audit a declined (or held) offer and tell the payer why when the order is
 * known. A held offer holds its order (no second payment while staff
 * review it); when the order cannot be held the bot must decline instead.
 * One commit: a repeated report stops at the record, so the payer's reason
 * has to be saved with it.
 */
export function recordDecline(
	input: DeclineInput,
	now = new Date()
): Promise<{ recorded: true; state: "declined" | "held" }> {
	return withTransaction(async (session) => {
		const order = await resolveDeclineOrder(input, session);
		const existing = await KeyTradeOfferModel.findOne(
			{ tradeOfferId: input.tradeOfferId },
			null,
			{ session }
		).lean<{ reason?: string; state: KeyTradeOfferState }>();
		if (existing?.state === "fulfilled" || existing?.state === "claimed") {
			throw new TradebotError(
				409,
				"OFFER_ALREADY_PROCESSED",
				`Offer already ${existing.state}`
			);
		}
		if (existing) {
			// duplicate report (bot retry): keep the first decision
			return {
				recorded: true,
				state: existing.state === "held" ? "held" : "declined",
			};
		}
		const { reason, state } = await decideHold(order, input, now, session);
		await upsertOfferRecord(
			{
				itemsToGive: input.itemsToGive,
				itemsToReceive: input.itemsToReceive,
				orderId: order?._id ?? null,
				partner: input.partner,
				reason,
				state,
				tradeOfferId: input.tradeOfferId,
				userId: order?.userId ?? null,
			},
			session
		);
		if (order) {
			await tellPayer(order, state, reason, input.tradeOfferId, now, session);
		}
		return { recorded: true, state };
	});
}

/** A requested hold becomes a decline when the order cannot be held for the offer. */
async function decideHold(
	order: OrderLean | null,
	input: DeclineInput,
	now: Date,
	session: ClientSession
): Promise<{ reason: string; state: "declined" | "held" }> {
	if (input.state !== "held") {
		return { reason: input.reason, state: "declined" };
	}
	if (order && (await holdOrder(order, input, now, session))) {
		return { reason: input.reason, state: "held" };
	}
	return {
		reason: order?.status === "held" ? "ORDER_HELD" : "ORDER_NOT_PENDING",
		state: "declined",
	};
}

/** Last decline on the order (shown in the exchange) + notification. */
async function tellPayer(
	order: OrderLean,
	state: "declined" | "held",
	reason: string,
	tradeOfferId: string,
	now: Date,
	session: ClientSession
): Promise<void> {
	const held = state === "held";
	if (!held && order.status !== "fulfilled") {
		await KeyPaymentOrderModel.updateOne(
			{ _id: order._id },
			{
				$set: {
					lastDecline: { at: now, kind: "declined", reason, tradeOfferId },
				},
			},
			{ session }
		);
	}
	await notify(
		{
			message: held
				? `Your trade offer is on hold for manual review: ${declineMessage(reason)} Do not send another offer.`
				: `Your trade offer was declined: ${declineMessage(reason)}`,
			payload: { href: "/bank", orderId: String(order._id), reason },
			recipientId: order.userId,
			title: held ? "Trade offer on hold" : "Trade offer declined",
			type: "tradebot.declined",
		},
		session
	);
}

export async function getOfferRecord(tradeOfferId: string) {
	const rec = await KeyTradeOfferModel.findOne({ tradeOfferId }).lean<{
		orderId?: ObjectId;
		reason?: string;
		state: KeyTradeOfferState;
		tradeOfferId: string;
	}>();
	return rec
		? {
				orderId: rec.orderId ? String(rec.orderId) : null,
				reason: rec.reason ?? "",
				state: rec.state,
				tradeOfferId: rec.tradeOfferId,
			}
		: null;
}

/** Orders whose offer the bot must still settle: accepted-but-unfulfilled, and held offers. */
export async function listUnfulfilled(limit = 100) {
	const rows = await KeyPaymentOrderModel.find({
		status: { $in: ["accepted", "held"] },
		tradeOfferId: { $type: "string" },
	})
		.sort({ acceptedAt: 1, createdAt: 1 })
		.limit(limit)
		.lean<OrderLean[]>();
	return rows.map((o) => ({
		acceptedAt: isoOrNull(o.acceptedAt),
		count: itemsRequired(o),
		give: orderTerms(o).give,
		id: String(o._id),
		keysRequired: o.keysRequired,
		status: o.status as "accepted" | "held",
		steamId: o.steamId,
		tradeOfferId: o.tradeOfferId as string,
	}));
}
