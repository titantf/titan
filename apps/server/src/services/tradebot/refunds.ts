// After a payment: refunds, trades Steam rolls back, and the staff tools.

import {
	DonationModel,
	ExchangeOrderModel,
	KeyPaymentModel,
	KeyPaymentOrderModel,
	PaymentOrderModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { shortenPlus } from "../commerce/plus";
import { takeFromEnds } from "../commerce/plus-ends";
import type { ClientSession, ObjectId } from "../commerce/types";
import { notify } from "../commerce/users";
import type { TradebotConfig } from "./config";
import { recordDonationStatus } from "./donations";
import { TradebotError } from "./errors";
import { takeBackPayout } from "./exchange-credit";
import { type FulfilResult, fulfilOrder } from "./fulfil";
import { STILL_PAID, toVerify } from "./payments-verify";
import { walletText } from "./products";
import {
	type Id,
	type OrderLean,
	type PaymentLean,
	type Revoked,
	type SerializedKeyOrder,
	serializeOrder,
	serializePayment,
	takenBefore,
	upsertOfferRecord,
	VERIFY_WINDOW_MS,
} from "./records";
import { reversalOf } from "./trade-states";

interface RefundOptions {
	adminId?: Id | undefined;
	automatic: boolean;
	note: string;
	reason: "CHARGEBACK" | "STEAM_ROLLBACK";
	/** What Steam did to the trade: the payer is told in the same commit. */
	reversal?: string;
	/** Take back what the payment gave: Titan+ time, gems or credits. */
	revokePlus: boolean;
}

/** Set the refund flag (or, on an already flagged payment, the revoked part). */
async function writeRefundFlag(
	payment: PaymentLean,
	flagged: boolean,
	revoked: Revoked,
	options: RefundOptions,
	now: Date,
	session: ClientSession
): Promise<void> {
	const res = flagged
		? await KeyPaymentModel.updateOne(
				{ _id: payment._id },
				{
					$set: {
						// Steam reversed a payment that staff had only flagged.
						...(options.automatic
							? { "refund.automatic": true, "refund.reason": options.reason }
							: {}),
						"refund.owedAmount": revoked.owedAmount,
						"refund.revokedAmount": revoked.revokedAmount,
						"refund.revokedMs": revoked.revokedMs,
					},
				},
				{ session }
			)
		: await KeyPaymentModel.updateOne(
				{ _id: payment._id, "refund.flaggedAt": { $exists: false } },
				{
					$set: {
						refund: {
							automatic: options.automatic,
							flaggedAt: now,
							...(options.adminId ? { flaggedById: options.adminId } : {}),
							note: options.note,
							reason: options.reason,
							...revoked,
						},
					},
				},
				{ session }
			);
	if (res.matchedCount !== 1) {
		throw new TradebotError(409, "ALREADY_FLAGGED", "Payment already flagged");
	}
}

/** Billing row refunded, Donation removed (goal, top supporters, billing), order marked. */
async function markLedgersRefunded(
	payment: PaymentLean,
	now: Date,
	session: ClientSession
): Promise<void> {
	const paymentOrder = await PaymentOrderModel.findOneAndUpdate(
		{
			...(payment.paymentOrderId
				? { _id: payment.paymentOrderId }
				: { polarOrderId: `tf2keys:${payment.tradeOfferId}` }),
			status: "fulfilled",
		},
		{ $set: { status: "refunded" } },
		{ session }
	).lean<{ _id: ObjectId }>();
	const donationOrderId = payment.paymentOrderId ?? paymentOrder?._id;
	if (donationOrderId) {
		await DonationModel.deleteOne(
			{ paymentOrderId: donationOrderId },
			{ session }
		);
	}
	if (payment.exchangeOrderId) {
		await ExchangeOrderModel.updateOne(
			{ _id: payment.exchangeOrderId },
			{ $set: { handledAt: now, status: "refunded" } },
			{ session }
		);
	}
	await KeyPaymentOrderModel.updateOne(
		{ _id: payment.orderId },
		{ $set: { refundedAt: now } },
		{ session }
	);
}

/** Take back what the payment gave, as far as it is still there. */
async function revokePayment(
	payment: PaymentLean,
	endedMs: number,
	now: Date,
	session: ClientSession
): Promise<Revoked> {
	const back =
		(payment.payout ?? 0) > 0
			? await takeBackPayout(payment, session)
			: { owed: 0, taken: 0 };
	const leftMs = payment.grantedMs - endedMs;
	return {
		endedMs,
		owedAmount: back.owed,
		revokedAmount: back.taken,
		revokedMs:
			leftMs > 0 ? await shortenPlus(payment.userId, leftMs, session, now) : 0,
	};
}

const REVERSED_TEXT = {
	credits: "the credits",
	gems: "the gems",
	plus: "the Titan+ months",
} as const;

/** What the player reads: taken back, or already spent and so not taken. */
function takenBackText(
	product: keyof typeof REVERSED_TEXT,
	{ owedAmount: owed, revokedAmount: taken }: Revoked
): string {
	const all = `, so ${REVERSED_TEXT[product]} you got for it were taken back`;
	if (product === "plus" || owed === 0) {
		return `${all}.`;
	}
	const spent = walletText(product, owed);
	return taken > 0
		? `${all}, except ${spent} you had already spent. Staff will contact you.`
		: `. You had already spent the ${spent} you got for it, so staff will contact you.`;
}

const tellReversed = (
	payment: PaymentLean,
	reversal: string,
	revoked: Revoked,
	session: ClientSession
): Promise<void> =>
	notify(
		{
			message: `Your trade with the bot was reversed on Steam (${reversal})${takenBackText(payment.product ?? "plus", revoked)} Contact support if this is a mistake.`,
			payload: { href: "/bank", tradeOfferId: payment.tradeOfferId },
			recipientId: payment.userId,
			title: "Trade reversed",
			type: "tradebot.reversed",
		},
		session
	);

/** 403: staff leave their own payment to somebody else, as with a fulfil by hand (./fulfil). */
function assertNotOwnPayment(
	payment: PaymentLean,
	adminId: Id | undefined
): void {
	if (adminId && String(payment.userId) === String(adminId)) {
		throw new TradebotError(
			403,
			"PAYMENT_OWN",
			"Another admin has to handle your own payment"
		);
	}
}

/**
 * Flag a payment refunded: removes its Donation (monthly goal, top
 * supporters, billing), marks the PaymentOrder refunded and the order, and
 * optionally revokes what it gave: Titan+ time, gems or credits (recording
 * what was actually removed). A flagged payment can still be revoked later, once.
 */
function refundPayment(
	paymentId: Id,
	options: RefundOptions,
	now = new Date()
) {
	return withTransaction(async (session) => {
		const payment = await KeyPaymentModel.findById(paymentId, null, {
			session,
		}).lean<PaymentLean>();
		if (!payment) {
			throw new TradebotError(404, "PAYMENT_NOT_FOUND", "Payment not found");
		}
		assertNotOwnPayment(payment, options.adminId);
		const flagged = Boolean(payment.refund?.flaggedAt);
		const before = takenBefore(payment);
		if (!flagged) {
			const { grantedMs, paymentOrderId: order, userId } = payment;
			before.endedMs = await takeFromEnds(userId, order, grantedMs, session);
		}
		const revoke =
			options.revokePlus &&
			(payment.grantedMs > 0 || (payment.payout ?? 0) > 0) &&
			before.revokedMs + before.revokedAmount + before.owedAmount === 0;
		if (flagged && !revoke) {
			throw new TradebotError(
				409,
				"ALREADY_FLAGGED",
				"Payment already flagged"
			);
		}
		const revoked = revoke
			? await revokePayment(payment, before.endedMs, now, session)
			: before;
		await writeRefundFlag(payment, flagged, revoked, options, now, session);
		if (!flagged) {
			await markLedgersRefunded(payment, now, session);
		}
		if (options.reversal) {
			await tellReversed(payment, options.reversal, revoked, session);
		}
		const fresh = await KeyPaymentModel.findById(payment._id, null, {
			session,
		}).lean<PaymentLean>();
		return serializePayment(fresh ?? payment);
	});
}

/**
 * The recent gem payments behind one withdrawal: the bot reads them on Steam
 * again before it makes the offer, however short ago the last check was. More
 * than `limit` is refused: a part of them would read as all of them.
 */
export async function listGemPaymentsBehind(
	orderId: string,
	now = new Date(),
	limit = 50
) {
	const order = await ExchangeOrderModel.findById(orderId, {
		userId: 1,
	}).lean<{ userId: ObjectId }>();
	if (!order) {
		return [];
	}
	const payments = await KeyPaymentModel.find({
		product: "gems",
		...STILL_PAID,
		receivedAt: { $gte: new Date(now.getTime() - VERIFY_WINDOW_MS) },
		source: "bot",
		userId: order.userId,
	})
		.limit(limit + 1)
		.lean<PaymentLean[]>();
	if (payments.length > limit) {
		throw new TradebotError(
			409,
			"TOO_MANY_PAYMENTS",
			"Too many recent gem payments to check, so staff handle this withdrawal"
		);
	}
	return payments.map(toVerify);
}

/**
 * Bot report of a fulfilled trade's current Steam state: ETradeStatus, and
 * the ETradeOfferState when the bot read it. A reversal (Steam Support or
 * escrow rollback, failed commit, or an offer that turned InvalidItems,
 * Countered or Canceled after it was accepted) reverses the payment: refund
 * flag, what it gave taken back (what was already spent is recorded as owed
 * and staff are told), Donation removed, payer notified and blocked from
 * trading with the bot again. All in one commit: a reversed payment is never
 * checked again. The look is noted last, so a failed reversal stays due.
 */
export async function recordTradeVerification(
	input: {
		offerState?: number | undefined;
		tradeOfferId: string;
		tradeStatus: number;
	},
	now = new Date()
): Promise<{ reversed: boolean }> {
	const payment = await KeyPaymentModel.findOne({
		tradeOfferId: input.tradeOfferId,
	}).lean<PaymentLean>();
	if (!payment) {
		const donation = await recordDonationStatus(input, now);
		if (donation) {
			return donation;
		}
		throw new TradebotError(404, "PAYMENT_NOT_FOUND", "Payment not found");
	}
	const noteLook = () =>
		KeyPaymentModel.updateOne(
			{ _id: payment._id },
			{ $set: { tradeStatus: input.tradeStatus, verifiedAt: now } }
		);
	const reversal = reversalOf(input);
	if (!reversal) {
		await noteLook();
		return { reversed: false };
	}
	try {
		await refundPayment(
			payment._id,
			{
				automatic: true,
				note: `Steam ${reversal} (status ${input.tradeStatus}${input.offerState === undefined ? "" : `, offer state ${input.offerState}`})`,
				reason: "STEAM_ROLLBACK",
				reversal,
				revokePlus: true,
			},
			now
		);
	} catch (error) {
		if (!(error instanceof TradebotError && error.code === "ALREADY_FLAGGED")) {
			throw error;
		}
	}
	await noteLook();
	return { reversed: true };
}

/* ---------------------------------- admin --------------------------------- */

export interface AdminFulfilInput {
	/** Received asset ids (validated like the bot's; never paid twice). */
	assetIds?: string[] | undefined;
	note: string;
	/** Real Steam offer that paid the order; must match the order's claimed offer when it has one. */
	tradeOfferId?: string | undefined;
}

/**
 * Staff fulfil (e.g. items received outside the bot). The order and its offer
 * id are read inside the fulfil transaction, so this never races a bot claim
 * and never overwrites the claimed offer. Held orders are refused: the bot
 * fulfils them once the trade is complete.
 */
export function adminFulfil(
	orderId: string,
	adminId: Id,
	input: AdminFulfilInput,
	config: TradebotConfig
): Promise<FulfilResult> {
	return fulfilOrder(
		{
			assetIds: input.assetIds ?? [],
			manualById: adminId,
			note: input.note,
			orderId,
			receivedAt: new Date(),
			source: "manual",
			tradeOfferId: input.tradeOfferId,
		},
		config
	);
}

/** The player accepted the offer the bot sent, and Steam has not settled it. */
const waitsForBotOffer = (order: OrderLean): boolean =>
	order.status === "accepted" &&
	Boolean(
		order.tradeOfferId && order.botOffer?.offerIds?.includes(order.tradeOfferId)
	);

/**
 * Close an order whose items never arrived (stuck accepted, held, pending):
 * frees the user's open-order slot. A still-active offer is then declined by
 * the bot (its offer record becomes "released"). Refused while the player has
 * accepted the bot's own offer: closed, the bot would no longer look at that
 * trade, and items that arrive later would pay nothing.
 */
export async function adminFailOrder(
	orderId: string,
	adminId: Id,
	note: string,
	config: TradebotConfig,
	now = new Date()
): Promise<SerializedKeyOrder> {
	const order = await withTransaction(async (session) => {
		const current = await KeyPaymentOrderModel.findById(orderId, null, {
			session,
		}).lean<OrderLean>();
		if (current && waitsForBotOffer(current)) {
			throw new TradebotError(
				409,
				"BOT_OFFER_ACCEPTED",
				"The player accepted the bot's trade offer for this order, so it cannot be closed yet. The bot pays it when Steam completes the trade, or opens it again when the trade fails."
			);
		}
		const updated = await KeyPaymentOrderModel.findOneAndUpdate(
			{ _id: orderId, status: { $in: ["pending", "accepted", "held"] } },
			{
				$set: {
					failureReason: `${note} (staff ${String(adminId)})`,
					lastDecline: {
						at: now,
						kind: "released",
						reason: "ADMIN_FAILED",
						tradeOfferId: "",
					},
					status: "failed",
				},
				$unset: { open: "" },
			},
			{ returnDocument: "after", session }
		).lean<OrderLean>();
		if (!updated) {
			throw new TradebotError(
				409,
				"ORDER_NOT_FAILABLE",
				"Only pending, held or accepted orders can be closed"
			);
		}
		if (updated.tradeOfferId) {
			await upsertOfferRecord(
				{
					orderId: updated._id,
					partner: updated.steamId,
					reason: "ADMIN_FAILED",
					state: "released",
					tradeOfferId: updated.tradeOfferId,
					userId: updated.userId,
				},
				session
			);
		}
		await notify(
			{
				message: `Your trade order ${updated.code} was closed by staff: ${note}`,
				payload: { href: "/bank", orderId: String(updated._id) },
				recipientId: updated.userId,
				title: "Trade order closed",
				type: "tradebot.failed",
			},
			session
		);
		return updated;
	});
	return serializeOrder(order, config, now.getTime());
}

/** Flag a payment as refunded/disputed (keys returned or charged back); optionally revoke the Titan+ granted. */
export function adminFlagRefund(
	paymentId: string,
	adminId: Id,
	input: { note: string; revokePlus: boolean }
) {
	return refundPayment(paymentId, {
		adminId,
		automatic: false,
		note: input.note,
		reason: "CHARGEBACK",
		revokePlus: input.revokePlus,
	});
}
