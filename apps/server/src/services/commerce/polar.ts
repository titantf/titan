// Polar fulfilment (registered into @hype/auth/lib/polar-hooks at startup).
//
// Products (ids from env):
//   POLAR_PRODUCT_TITAN_PLUS  "titan-plus"  subscription (or one-time with metadata.months)
//   POLAR_PRODUCT_GIFTCARD    "giftcard"    one-time; metadata.credits = site credits ($) per unit
//   POLAR_PRODUCT_EXP_PACK    "exp-pack"    one-time; metadata.itemId = StoreItem id / legacy item_id
//   POLAR_PRODUCT_GEMS        "gem-pack"    one-time; metadata.gems = gems in the pack (./gem-pack)
//   POLAR_PRODUCT_EXCHANGE    (optional, pay-what-you-want) TF2 keys / refined orders
// Every order is fulfilled exactly once: a PaymentOrder keyed by the Polar
// order id is written in the same transaction as the grant.
//
// Checkouts are created by the server only (./checkout), which records a
// CheckoutIntent. Order metadata is never trusted for who receives a gift
// card, and an order whose net amount is $0, discounted or below the
// server-set price is recorded as failed ("amount mismatch") instead of
// being fulfilled. Refunds live in ./polar-refund.
import type {
	PolarFailure,
	PolarFulfilment,
	PolarOrder,
	PolarSubscription,
	SubscriptionEvent,
} from "@hype/auth/lib/polar-hooks";
import { PaymentOrderModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logEvent } from "../../lib/request-log";
import { sharePurchase } from "../social/moment-events-site";
import { alertPaidTf2Order } from "./exchange-tf2";
import { alertFailedPayment, recordPaymentOutcome } from "./payment-outcome";
import { fulfilOrder } from "./polar-fulfil";
import { type PolarProductIds, slugFor, userIdOf } from "./polar-product";
import { emailOrderReceipt } from "./polar-receipt";
import { handleOrderRefunded } from "./polar-refund";
import { applySubscriptionEvent } from "./polar-subscription";
import { alertSecondSubscription } from "./second-subscription";

export { grantPlusPurchase, type PlusPurchaseGrant } from "./plus-purchase";
export { amountProblem, type Fulfilled } from "./polar-fulfil";
export {
	GIFTCARD_CREDIT_CENTS_PER_USD_CENT,
	type PolarProductIds,
	type PolarSlug,
	plusDurationMs,
	slugFor,
	userIdOf,
} from "./polar-product";

/** order.paid → fulfil once. */
export async function handleOrderPaid(
	order: PolarOrder,
	ids: PolarProductIds
): Promise<void> {
	const slug = slugFor(order.productId, ids);
	const userId = userIdOf(order);
	const outcome = await withTransaction(async (session) => {
		const existing = await PaymentOrderModel.findOne(
			{ polarOrderId: order.id },
			null,
			{ session }
		);
		if (existing && existing.status !== "processing") {
			return null; // already fulfilled / refunded / failed
		}
		const payment =
			existing ??
			(
				await PaymentOrderModel.create(
					[
						{
							amountCents: order.totalAmount,
							billingReason: order.billingReason,
							currency: order.currency,
							polarCustomerId: order.customerId,
							polarOrderId: order.id,
							polarProductId: order.productId ?? "",
							polarSubscriptionId: order.subscriptionId ?? undefined,
							productName: order.product?.name ?? order.description,
							slug,
							userId: userId ?? undefined,
						},
					],
					{ session }
				)
			)[0];
		if (!payment) {
			throw new Error("payment order insert failed");
		}
		const result = await fulfilOrder(order, slug, userId, payment._id, session);
		await PaymentOrderModel.updateOne(
			{ _id: payment._id },
			{
				$set: {
					fulfilledAt: new Date(),
					fulfilment: result.fulfilment,
					status: result.status,
				},
			},
			{ session }
		);
		await recordPaymentOutcome(order, userId, payment._id, result, session);
		if (result.status === "fulfilled" && userId) {
			await sharePurchase(userId, order, slug, { session });
		}
		return result;
	});
	const fulfilled = outcome?.status === "fulfilled" && outcome.fulfilment;
	emailOrderReceipt(order, fulfilled ? userId : null);
	alertPaidTf2Order(slug === "exchange" && fulfilled);
	if (outcome?.status === "failed") {
		alertFailedPayment(order.id);
	}
}

/**
 * subscription.active / canceled / revoked → PlusSubscription state, moving
 * forward only (./polar-subscription). Staff hear of a second one that runs
 * next to it (./second-subscription).
 */
export async function handleSubscription(
	sub: PolarSubscription,
	event: SubscriptionEvent,
	ids: PolarProductIds
): Promise<void> {
	if (slugFor(sub.productId, ids) !== "titan-plus") {
		return;
	}
	const userId = userIdOf(sub);
	if (!userId) {
		return;
	}
	await applySubscriptionEvent(sub, event, userId);
	alertSecondSubscription(userId);
}

/**
 * A failed fulfilment (Polar redelivers it): an error-level event with the
 * Polar event, object id and stack, on the webhook request's wide event.
 */
export function reportPolarFailure(failure: PolarFailure, error: unknown) {
	logEvent(
		"error",
		{
			action: "polar.fulfilment_failed",
			polar: { event: failure.event, id: failure.id },
		},
		error
	);
}

export function createPolarFulfilment(ids: PolarProductIds): PolarFulfilment {
	return {
		onFailure: reportPolarFailure,
		orderPaid: (order) => handleOrderPaid(order, ids),
		orderRefunded: (order) => handleOrderRefunded(order),
		subscriptionChanged: (sub, event) => handleSubscription(sub, event, ids),
	};
}
