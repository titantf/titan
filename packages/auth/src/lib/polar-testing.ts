// Webhook payloads the way Polar sends them, for tests.

/** `data` of an order event. */
export const orderPayloadOf = (
	id: string,
	fields: Record<string, unknown> = {}
) => ({
	billing_reason: "purchase",
	checkout_id: "chk_1",
	created_at: "2026-12-01T10:00:00.123456Z",
	currency: "usd",
	customer: { external_id: "user_1", id: "cus_1" },
	customer_id: "cus_1",
	description: "Titan+",
	discount_amount: 0,
	discount_id: null,
	id,
	metadata: { recipient_id: "user_2" },
	net_amount: 239,
	product: { id: "prod_1", metadata: { bonus_months: 2 }, name: "Titan+" },
	product_id: "prod_1",
	refunded_amount: 0,
	refunded_tax_amount: 0,
	subscription: { recurring_interval: "month", recurring_interval_count: 1 },
	subscription_id: "sub_1",
	tax_amount: 21,
	total_amount: 260,
	...fields,
});

/** `data` of a subscription event. */
export const subscriptionPayloadOf = (
	id: string,
	fields: Record<string, unknown> = {}
) => ({
	cancel_at_period_end: false,
	created_at: "2026-12-01T10:00:00.123456Z",
	current_period_end: "2027-01-01T10:00:00Z",
	current_period_start: "2026-12-01T10:00:00Z",
	customer: { external_id: "user_1", id: "cus_1" },
	id,
	modified_at: null,
	product_id: "prod_1",
	status: "active",
	...fields,
});
