// Shapes and serializers the trade-bot services share: key orders, payments
// and the audit record of every trade offer.

import type {
	BotItem,
	BotOrderOffer,
	BotProduct,
} from "@hype/contracts/bot-exchange";
import {
	type KeyOrderBotOfferState,
	type KeyOrderWay,
	type KeyPaymentOrderStatus,
	KeyTradeOfferModel,
	type KeyTradeOfferState,
} from "@hype/db";
import { createdIsoOf, isoOrNull } from "@hype/db/lib/created-at";

import type { ClientSession, ObjectId } from "../commerce/types";
import {
	ORDER_GRACE_MS,
	orderOffersOpen,
	STUCK_AFTER_MS,
	type TradebotConfig,
} from "./config";
import { declineMessage } from "./messages";
import { itemsRequired, orderTerms } from "./products";

export type Id = string | ObjectId;

/**
 * ETradeStatus values meaning the items went back (failed after accept,
 * Steam Support rollback, escrow rollback). Mirrored in apps/trade-bot.
 */
export const TRADE_STATUS_COMPLETE = 3;
export const TRADE_ROLLED_BACK = new Set([4, 5, 6, 7, 8, 9, 11]);
/** Fulfilled bot payments are re-checked (daily) for this long. */
export const VERIFY_WINDOW_MS = 30 * 86_400_000;
export const VERIFY_EVERY_MS = 86_400_000;

type DeclineKind = "declined" | "held" | "released";

/* ------------------------------- serializers ------------------------------ */

export interface OrderLean {
	_id: ObjectId;
	acceptedAt?: Date | null;
	bonusMonth?: boolean | null;
	botOffer?: {
		claimedAt?: Date | null;
		offerIds?: string[];
		reason?: string | null;
		sentAt?: Date | null;
		state?: KeyOrderBotOfferState;
		tradeOfferId?: string | null;
	} | null;
	botSteamId?: string;
	cancelledAt?: Date | null;
	code: string;
	createdAt: Date;
	expiresAt: Date;
	failureReason?: string | null;
	fulfilledAt?: Date | null;
	give?: BotItem | null;
	idempotencyKey?: string | null;
	keysPerMonth?: number;
	keysRequired: number;
	lastDecline?: {
		at?: Date;
		kind?: string;
		reason?: string;
		tradeOfferId?: string;
	} | null;
	months: number;
	payout?: number | null;
	plusUntil?: Date | null;
	product?: BotProduct | null;
	refinedRequired?: number | null;
	refundedAt?: Date | null;
	status: KeyPaymentOrderStatus;
	steamId: string;
	tradeHold?: {
		checkedAt?: Date;
		days?: number;
		endsAt?: Date | null;
		status?: string;
	} | null;
	tradeOfferId?: string | null;
	updatedAt: Date;
	userId: ObjectId;
	way?: KeyOrderWay | null;
}

/** The payer's trade hold as the player and staff see it (null = never checked). */
export const serializeHold = (hold: OrderLean["tradeHold"]) =>
	hold?.status
		? {
				checkedAt: isoOrNull(hold.checkedAt),
				days: hold.days ?? 0,
				endsAt: isoOrNull(hold.endsAt),
				status: hold.status as "clear" | "held" | "unknown",
			}
		: null;

/**
 * The order has no use for an offer that is still open: it closed, ran out,
 * another offer pays it, the player sends the items themselves, or offers are
 * switched off. (An offer the player accepted is `closed`, so it never gets
 * here.)
 */
export const needsNoOffer = (
	o: OrderLean,
	config: TradebotConfig,
	now: number
): boolean =>
	!orderOffersOpen(config) ||
	o.way === "self" ||
	o.status !== "pending" ||
	o.expiresAt.getTime() + ORDER_GRACE_MS < now;

/** The bot's own offer as the player sees it (null = only the code way). */
function playerOffer(
	o: OrderLean,
	config: TradebotConfig,
	now: number
): BotOrderOffer | null {
	const offer = o.botOffer;
	if (!offer?.state) {
		return null;
	}
	const unused = needsNoOffer(o, config, now);
	if (offer.state === "wanted" && unused) {
		return null;
	}
	const gone = offer.state === "closed" || offer.state === "failed";
	if (o.way === "self" && gone) {
		return null;
	}
	const open = offer.state === "sending" || offer.state === "sent";
	return {
		message: offer.reason ? declineMessage(offer.reason) : null,
		reason: offer.reason ?? null,
		sentAt: isoOrNull(offer.sentAt),
		state: open && unused ? "cancelling" : offer.state,
		tradeOfferId: offer.tradeOfferId ?? null,
	};
}

const isStuck = (o: OrderLean, now: number): boolean =>
	o.status === "accepted" &&
	Boolean(o.acceptedAt) &&
	now - (o.acceptedAt as Date).getTime() > STUCK_AFTER_MS;

/** Which staff member closed an order stays in the database. */
const CLOSED_BY = / \(staff \w+\)$/;

export function serializeOrder(
	o: OrderLean,
	config: TradebotConfig,
	now = Date.now()
) {
	const terms = orderTerms(o);
	return {
		acceptedAt: isoOrNull(o.acceptedAt),
		bonusMonth: o.bonusMonth === true,
		botOffer: playerOffer(o, config, now),
		// Always the current bot: after a rotation the old account must never be shown next to the new trade link.
		botSteamId: config.botSteamId,
		code: o.code,
		createdAt: createdIsoOf(o),
		expiresAt: o.expiresAt.toISOString(),
		failureReason: o.failureReason?.replace(CLOSED_BY, "") ?? null,
		fulfilledAt: isoOrNull(o.fulfilledAt),
		give: terms.give,
		id: String(o._id),
		/** Items to give, all of the kind `give`. */
		itemCount: itemsRequired(terms),
		keysRequired: o.keysRequired,
		lastDecline: o.lastDecline?.reason
			? {
					at: isoOrNull(o.lastDecline.at),
					code: o.lastDecline.reason,
					kind: (o.lastDecline.kind ?? "declined") as DeclineKind,
					message: declineMessage(o.lastDecline.reason),
				}
			: null,
		months: o.months,
		payout: terms.payout,
		plusUntil: isoOrNull(o.plusUntil),
		product: terms.product,
		refundedAt: isoOrNull(o.refundedAt),
		status: o.status,
		stuck: isStuck(o, now),
		tradeHold: serializeHold(o.tradeHold),
		tradeOfferId: o.tradeOfferId ?? null,
		tradeUrl: config.tradeUrl,
	};
}
export type SerializedKeyOrder = ReturnType<typeof serializeOrder>;

export interface PaymentLean {
	_id: ObjectId;
	assetIds: string[];
	bonusMonth: boolean;
	createdAt: Date;
	exchangeOrderId?: ObjectId;
	grantedMs: number;
	keys: number;
	manualById?: ObjectId;
	months: number;
	note?: string;
	orderId: ObjectId;
	paymentOrderId?: ObjectId;
	payout?: number;
	plusUntil?: Date;
	product?: BotProduct;
	receivedAt: Date;
	refined?: number;
	refund?: {
		automatic?: boolean;
		endedMs?: number;
		flaggedAt?: Date;
		flaggedById?: ObjectId;
		note?: string;
		owedAmount?: number;
		reason?: string;
		revokedAmount?: number;
		revokedMs?: number;
	};
	source: "bot" | "manual";
	steamId: string;
	tradeId?: string;
	tradeOfferId: string;
	tradeStatus?: number;
	userId: ObjectId;
	verifiedAt?: Date;
}

/** What a refund really took back. */
export interface Revoked {
	/** Titan+ time that was gone already: staff had ended it. */
	endedMs: number;
	/** Gems or credits already spent, so not taken (staff were told). */
	owedAmount: number;
	revokedAmount: number;
	revokedMs: number;
}

/** What an earlier refund of the payment took back; zeros without one. */
export const takenBefore = ({ refund }: PaymentLean): Revoked => ({
	endedMs: refund?.endedMs ?? 0,
	owedAmount: refund?.owedAmount ?? 0,
	revokedAmount: refund?.revokedAmount ?? 0,
	revokedMs: refund?.revokedMs ?? 0,
});

export const serializePayment = (p: PaymentLean) => ({
	assetIds: p.assetIds,
	bonusMonth: p.bonusMonth,
	createdAt: createdIsoOf(p),
	grantedMs: p.grantedMs,
	id: String(p._id),
	keys: p.keys,
	months: p.months,
	note: p.note ?? "",
	orderId: String(p.orderId),
	payout: p.payout ?? 0,
	plusUntil: isoOrNull(p.plusUntil),
	product: p.product ?? "plus",
	receivedAt: p.receivedAt.toISOString(),
	refined: p.refined ?? 0,
	refund: p.refund?.flaggedAt
		? {
				automatic: p.refund.automatic === true,
				flaggedAt: isoOrNull(p.refund.flaggedAt),
				flaggedById: p.refund.flaggedById ? String(p.refund.flaggedById) : null,
				note: p.refund.note ?? "",
				owedAmount: p.refund.owedAmount ?? 0,
				reason: p.refund.reason ?? "CHARGEBACK",
				revokedAmount: p.refund.revokedAmount ?? 0,
				revokedMs: p.refund.revokedMs ?? 0,
			}
		: null,
	source: p.source,
	steamId: p.steamId,
	tradeId: p.tradeId ?? null,
	tradeOfferId: p.tradeOfferId,
	tradeStatus: p.tradeStatus ?? null,
	userId: String(p.userId),
	verifiedAt: isoOrNull(p.verifiedAt),
});
export type SerializedKeyPayment = ReturnType<typeof serializePayment>;

interface OfferRecordInput {
	itemsToGive?: number | undefined;
	itemsToReceive?: number | undefined;
	orderId?: Id | null;
	partner: string;
	reason?: string;
	state: KeyTradeOfferState;
	tradeOfferId: string;
	userId?: Id | null;
}

export function upsertOfferRecord(
	input: OfferRecordInput,
	session?: ClientSession
) {
	return KeyTradeOfferModel.updateOne(
		{ tradeOfferId: input.tradeOfferId },
		{
			$set: {
				partnerSteamId: input.partner,
				reason: input.reason ?? "",
				state: input.state,
				...(input.orderId ? { orderId: input.orderId } : {}),
				...(input.userId ? { userId: input.userId } : {}),
				...(input.itemsToGive === undefined
					? {}
					: { itemsToGive: input.itemsToGive }),
				...(input.itemsToReceive === undefined
					? {}
					: { itemsToReceive: input.itemsToReceive }),
			},
		},
		{ session, upsert: true }
	);
}
