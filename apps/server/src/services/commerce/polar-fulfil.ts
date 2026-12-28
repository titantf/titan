// Fulfils a paid Polar order once: Titan+, gift cards, EXP packs and gems.
import type { PolarOrder } from "@hype/auth/lib/polar-hooks";
import { CheckoutIntentModel } from "@hype/db";

import { createCoupon, generateGiftCode } from "./coupons";
import { CommerceError } from "./errors";
import { markTf2OrderPaid } from "./exchange-tf2";
import { fulfilGemPack } from "./gem-pack";
import { giftCardRecipient } from "./gift-card-recipient";
import { getStoreItem } from "./items";
import { grantPaid } from "./paid-items";
import { grantPlusPurchase } from "./plus-purchase";
import {
	GIFTCARD_CREDIT_CENTS_PER_USD_CENT,
	metaNumber,
	metaString,
	type PolarSlug,
	plusDurationMs,
} from "./polar-product";
import type { ClientSession, ObjectId } from "./types";
import { type CommerceProfile, getProfileByUserId, notify } from "./users";

export type Fulfilled = Record<string, unknown>;

/** What the server recorded when it created the checkout (see ./checkout). */
interface Intent {
	exchangeOrderId?: ObjectId | null;
	expectedCents?: number | null;
	recipientId?: ObjectId | null;
	slug: string;
}

function findIntent(
	order: PolarOrder,
	userId: string,
	session: ClientSession
): Promise<Intent | null> {
	if (!order.checkoutId) {
		return Promise.resolve(null);
	}
	return CheckoutIntentModel.findOne(
		{ polarCheckoutId: order.checkoutId, userId },
		null,
		{ session }
	).lean<Intent>();
}

/**
 * Why an order must not be fulfilled at face value, or null. No discount is
 * honoured (server checkouts disable codes), $0 orders (trials, 100% codes)
 * grant nothing, and server-priced orders must be paid in full.
 */
export function amountProblem(
	order: Pick<PolarOrder, "discountAmount" | "discountId" | "netAmount">,
	expectedCents?: number | null
): string | null {
	if ((order.discountAmount ?? 0) > 0 || order.discountId) {
		return "amount mismatch: discount applied";
	}
	if (!(order.netAmount > 0)) {
		return "amount mismatch: nothing paid";
	}
	if (typeof expectedCents === "number" && order.netAmount < expectedCents) {
		return "amount mismatch: paid below price";
	}
	return null;
}

function fulfilPlus(
	order: PolarOrder,
	profile: CommerceProfile,
	paymentOrderId: ObjectId,
	session: ClientSession
): Promise<Fulfilled> {
	return grantPlusPurchase(
		profile,
		{
			amountCents: order.totalAmount,
			currency: order.currency.toUpperCase(),
			durationMs: plusDurationMs(order),
			firstTimeEligible: ["purchase", "subscription_create"].includes(
				order.billingReason
			),
			paymentOrderId,
		},
		session
	);
}

async function fulfilGiftCard(
	order: PolarOrder,
	profile: CommerceProfile,
	paymentOrderId: ObjectId,
	intent: Intent | null,
	session: ClientSession
): Promise<Fulfilled> {
	const perUnit = metaNumber(order.product?.metadata, "credits");
	const creditsCents = perUnit
		? Math.round(perUnit * 100)
		: order.netAmount * GIFTCARD_CREDIT_CENTS_PER_USD_CENT;
	const code = generateGiftCode();
	const coupon = await createCoupon(
		{
			code,
			comments: `Gift card (${order.product?.name ?? "Polar"})`,
			kind: "giftcard",
			paymentOrderId,
			purchasedById: profile.userId,
			reward: { amount: creditsCents, type: "credits" },
			uses: 1,
			validSeconds: 0,
		},
		session
	);
	// Optional recipient picked when the server created the checkout (never
	// read from order metadata, which a third party could have set).
	const recipientId = await giftCardRecipient(profile, intent, session);
	const valid = Boolean(recipientId);
	await notify(
		{
			message: valid
				? `${profile.name ?? "Someone"} sent you a gift card worth $${(creditsCents / 100).toFixed(2)} credits. Redeem code ${code} on the Promotions page.`
				: `Your gift card worth $${(creditsCents / 100).toFixed(2)} credits is ready. Code: ${code} — redeem it on the Promotions page or share it with a friend.`,
			payload: {
				code,
				couponId: String(coupon?._id),
				href: "/promotions",
			},
			recipientId: recipientId ?? profile.userId,
			senderId: valid ? profile.userId : undefined,
			title: valid ? "New Gift" : "Gift Card Ready",
			type: "giftcard.issued",
		},
		session
	);
	return {
		code,
		couponId: String(coupon?._id),
		creditsCents,
		...(recipientId ? { recipientId } : {}),
	};
}

async function fulfilExpPack(
	order: PolarOrder,
	profile: CommerceProfile,
	session: ClientSession
): Promise<Fulfilled> {
	const meta = order.product?.metadata;
	const itemRef =
		metaString(meta, "itemId") ?? String(metaNumber(meta, "itemId") ?? "");
	if (!itemRef) {
		throw new Error("exp-pack product has no metadata.itemId");
	}
	const item = await getStoreItem(itemRef, session);
	const quantity = Math.min(100, Math.round(metaNumber(meta, "quantity") ?? 1));
	const ids = await grantPaid(order, profile, item._id, quantity, session);
	await notify(
		{
			message: `Your purchase of ${quantity}× ${item.name} has been delivered to your inventory.`,
			payload: { href: "/inventory", itemId: String(item._id) },
			recipientId: profile.userId,
			title: "Order Delivered",
			type: "exppack.delivered",
		},
		session
	);
	return {
		inventoryIds: ids.map(String),
		itemId: String(item._id),
	};
}

interface Outcome {
	fulfilment: Fulfilled;
	status: "fulfilled" | "failed";
}

const failed = (reason: string): Outcome => ({
	fulfilment: { reason },
	status: "failed",
});

export async function fulfilOrder(
	order: PolarOrder,
	slug: PolarSlug,
	userId: string | null,
	paymentId: ObjectId,
	session: ClientSession
): Promise<Outcome> {
	if (!userId) {
		return failed("customer has no externalId");
	}
	// Only a missing profile is a permanent failure. Anything else (a
	// transient database error) must abort the transaction so the webhook
	// answers non-2xx and Polar redelivers, instead of recording a paid order
	// as failed for good.
	const profile = await getProfileByUserId(userId, session).catch(
		(error: unknown) => {
			if (
				error instanceof CommerceError &&
				error.code === "PROFILE_NOT_FOUND"
			) {
				return null;
			}
			throw error;
		}
	);
	if (!profile) {
		return failed("no profile for customer");
	}
	const intent = await findIntent(order, userId, session);
	const problem = amountProblem(order, intent?.expectedCents);
	if (problem) {
		return failed(problem);
	}
	switch (slug) {
		case "titan-plus":
			return {
				fulfilment: await fulfilPlus(order, profile, paymentId, session),
				status: "fulfilled",
			};
		case "giftcard":
			return {
				fulfilment: await fulfilGiftCard(
					order,
					profile,
					paymentId,
					intent,
					session
				),
				status: "fulfilled",
			};
		case "exp-pack":
			return {
				fulfilment: await fulfilExpPack(order, profile, session),
				status: "fulfilled",
			};
		case "gem-pack":
			return {
				fulfilment: await fulfilGemPack(order, profile, paymentId, session),
				status: "fulfilled",
			};
		case "exchange": {
			const exchangeOrderId = intent?.exchangeOrderId
				? String(intent.exchangeOrderId)
				: metaString(order.metadata, "exchangeOrderId");
			if (!exchangeOrderId) {
				return failed("no exchangeOrderId");
			}
			const result = await markTf2OrderPaid(
				exchangeOrderId,
				userId,
				order.netAmount,
				paymentId,
				session
			);
			return {
				fulfilment: { exchangeOrderId, ...result },
				status: result.ok ? "fulfilled" : "failed",
			};
		}
		default:
			return failed("unknown product");
	}
}
