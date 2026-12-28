// The gift card of a payment that was refunded or charged back
// (./polar-refund): an unused code stops working, a used one takes its credits
// back. A friend who got the card is told (#4434): the buyer knows about their
// own refund, the friend cannot see it.
import { CouponClaimModel, CouponModel } from "@hype/db";
import { debit, InsufficientFunds } from "@hype/db/lib/wallet";

import type { ClientSession, ObjectId } from "./types";
import { type NotifyInput, notify } from "./users";

interface RefundedCard {
	_id: ObjectId;
	/** `recipientId`: the friend the code was sent to (./polar-fulfil). */
	fulfilment?: Record<string, unknown>;
	/** The buyer. */
	userId: ObjectId;
}

/** Tells the player who has the card, unless they are the buyer. */
async function tellFriend(
	payment: RefundedCard,
	friendId: unknown,
	notice: Pick<NotifyInput, "message" | "payload" | "title">,
	session: ClientSession
): Promise<void> {
	if (!friendId || String(friendId) === String(payment.userId)) {
		return;
	}
	await notify(
		{ ...notice, recipientId: String(friendId), type: "giftcard.refunded" },
		session
	);
}

/** Takes the credits back when the redeemer still has all of them. */
async function takeCredits(
	payment: RefundedCard,
	redeemerId: ObjectId,
	credits: number,
	session: ClientSession
): Promise<boolean> {
	if (credits <= 0) {
		return false;
	}
	try {
		await debit(redeemerId, "credits", credits, {
			reason: "giftcard.refund-clawback",
			ref: { id: payment._id, type: "PaymentOrder" },
			session,
		});
		return true;
	} catch (error) {
		if (!(error instanceof InsufficientFunds)) {
			throw error;
		}
		return false;
	}
}

/** Void an unused code, or claw the credits back from the redeemer. */
export async function revertGiftCard(
	payment: RefundedCard,
	session: ClientSession
): Promise<Record<string, unknown> | null> {
	const voided = await CouponModel.findOneAndUpdate(
		{ paymentOrderId: payment._id, usesRemaining: { $gt: 0 } },
		{ $set: { usesRemaining: 0 } },
		{ session }
	);
	if (voided) {
		await tellFriend(
			payment,
			payment.fulfilment?.recipientId,
			{
				message:
					"The payment for the gift card you were sent was refunded, so its code no longer works.",
				payload: { href: "/promotions" },
				title: "Gift Card Refunded",
			},
			session
		);
		return null;
	}
	const coupon = await CouponModel.findOne(
		{ paymentOrderId: payment._id },
		{ _id: 1, rewardAmount: 1 },
		{ session }
	).lean<{ _id: ObjectId; rewardAmount: number }>();
	if (!coupon) {
		return null;
	}
	const claim = await CouponClaimModel.findOne(
		{ couponId: coupon._id },
		{ userId: 1 },
		{ session }
	).lean<{ userId: ObjectId }>();
	if (!claim) {
		return null;
	}
	const credits = coupon.rewardAmount;
	const clawedBack = await takeCredits(payment, claim.userId, credits, session);
	if (clawedBack) {
		await tellFriend(
			payment,
			claim.userId,
			{
				message: `The payment for a gift card you redeemed was refunded, so its $${(credits / 100).toFixed(2)} credits were taken back.`,
				payload: { href: "/bank/history" },
				title: "Gift Card Refunded",
			},
			session
		);
	}
	return {
		clawedBack,
		couponId: String(coupon._id),
		creditsCents: credits,
		redeemerId: String(claim.userId),
		type: "giftcard.redeemed",
	};
}
