// Polar's webhook payloads as the billing code uses them. The SDK checks the
// signature but not the shape, and hands the JSON over as Polar sends it
// (snake_case, dates as text). A payload without a field we need throws here,
// so Polar sends it again instead of a payment being read as "nothing paid".
import { z } from "zod";

const text = z.string();
const maybeText = text.nullish();
const date = text.pipe(z.coerce.date());
const metadata = z.record(z.string(), z.unknown());

const orderPayload = z.object({
	billing_reason: text,
	checkout_id: maybeText,
	currency: text,
	customer: z.object({ external_id: maybeText }),
	customer_id: text,
	description: text,
	discount_amount: z.number(),
	discount_id: maybeText,
	id: text,
	metadata,
	net_amount: z.number(),
	product: z.object({ metadata, name: text }).nullish(),
	product_id: maybeText,
	refunded_amount: z.number(),
	refunded_tax_amount: z.number().nullish(),
	subscription: z
		.object({
			recurring_interval: text,
			recurring_interval_count: z.number().nullish(),
		})
		.nullish(),
	subscription_id: maybeText,
	total_amount: z.number(),
});

const subscriptionPayload = z.object({
	cancel_at_period_end: z.boolean(),
	created_at: date,
	current_period_end: date,
	current_period_start: date,
	customer: z.object({ external_id: maybeText }),
	id: text,
	modified_at: date.nullish(),
	product_id: text,
	status: text,
});

/** An order from a webhook; amounts in cents of `currency`. */
export function toPolarOrder(data: unknown) {
	const order = orderPayload.parse(data);
	return {
		billingReason: order.billing_reason,
		checkoutId: order.checkout_id ?? null,
		currency: order.currency,
		customer: { externalId: order.customer.external_id ?? null },
		customerId: order.customer_id,
		description: order.description,
		discountAmount: order.discount_amount,
		discountId: order.discount_id ?? null,
		id: order.id,
		metadata: order.metadata,
		netAmount: order.net_amount,
		product: order.product ?? null,
		productId: order.product_id ?? null,
		refundedAmount: order.refunded_amount,
		refundedTaxAmount: order.refunded_tax_amount ?? null,
		subscription: order.subscription
			? {
					recurringInterval: order.subscription.recurring_interval,
					recurringIntervalCount:
						order.subscription.recurring_interval_count ?? null,
				}
			: null,
		subscriptionId: order.subscription_id ?? null,
		totalAmount: order.total_amount,
	};
}

/** A subscription from a webhook. */
export function toPolarSubscription(data: unknown) {
	const sub = subscriptionPayload.parse(data);
	return {
		cancelAtPeriodEnd: sub.cancel_at_period_end,
		createdAt: sub.created_at,
		currentPeriodEnd: sub.current_period_end,
		currentPeriodStart: sub.current_period_start,
		customer: { externalId: sub.customer.external_id ?? null },
		id: sub.id,
		modifiedAt: sub.modified_at ?? null,
		productId: sub.product_id,
		status: sub.status,
	};
}

export type PolarOrder = ReturnType<typeof toPolarOrder>;
export type PolarSubscription = ReturnType<typeof toPolarSubscription>;
