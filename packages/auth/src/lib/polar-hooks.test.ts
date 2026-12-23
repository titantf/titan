// The Polar webhook handlers must fail (so Polar redelivers) until the API
// server registered its fulfilment, then delegate each event in the shape the
// billing code uses. A payload without a needed field fails, never "nothing paid".
import { describe, expect, test } from "bun:test";

import {
	onCustomerStateChanged,
	onOrderPaid,
	onOrderRefunded,
	onSubscriptionActive,
	onSubscriptionCanceled,
	onSubscriptionRevoked,
	onSubscriptionUpdated,
	type PolarFulfilment,
	type PolarOrder,
	type PolarSubscription,
	registerPolarFulfilment,
} from "./polar-hooks";
import { orderPayloadOf, subscriptionPayloadOf } from "./polar-testing";

const payload = (data: unknown) => ({ data }) as never;

/** A fulfilment that only keeps what it was given. */
const recorder = (kept: {
	orders?: PolarOrder[];
	subs?: PolarSubscription[];
}): PolarFulfilment => {
	const keepOrder = (order: PolarOrder) => {
		kept.orders?.push(order);
		return Promise.resolve();
	};
	return {
		orderPaid: keepOrder,
		orderRefunded: keepOrder,
		subscriptionChanged: (sub) => {
			kept.subs?.push(sub);
			return Promise.resolve();
		},
	};
};

describe("polar hooks", () => {
	test("throw while no fulfilment is registered (customer state is optional)", async () => {
		registerPolarFulfilment(null);
		await expect(onOrderPaid(payload({ id: "o1" }))).rejects.toThrow(
			"Polar fulfilment is not registered"
		);
		await expect(onOrderRefunded(payload({ id: "o1" }))).rejects.toThrow(
			"not registered"
		);
		await expect(onSubscriptionRevoked(payload({ id: "s1" }))).rejects.toThrow(
			"not registered"
		);
		await onCustomerStateChanged(payload({ id: "c1" }));
	});

	test("delegate to the registered fulfilment with the right event", async () => {
		const calls: unknown[][] = [];
		const impl: PolarFulfilment = {
			orderPaid: (order) => {
				calls.push(["paid", order.id]);
				return Promise.resolve();
			},
			orderRefunded: (order) => {
				calls.push(["refunded", order.id]);
				return Promise.resolve();
			},
			subscriptionChanged: (sub, event) => {
				calls.push([event, sub.id]);
				return Promise.resolve();
			},
		};
		registerPolarFulfilment(impl);
		await onOrderPaid(payload(orderPayloadOf("o")));
		await onOrderRefunded(payload(orderPayloadOf("r")));
		await onSubscriptionActive(payload(subscriptionPayloadOf("a")));
		await onSubscriptionCanceled(payload(subscriptionPayloadOf("c")));
		await onSubscriptionRevoked(payload(subscriptionPayloadOf("v")));
		await onSubscriptionUpdated(payload(subscriptionPayloadOf("u")));
		await onCustomerStateChanged(payload({ id: "s" }));
		expect(calls).toEqual([
			["paid", "o"],
			["refunded", "r"],
			["active", "a"],
			["canceled", "c"],
			["revoked", "v"],
			["updated", "u"],
		]);
	});

	test("an order reaches the billing code with its amounts, ids and metadata", async () => {
		const orders: PolarOrder[] = [];
		registerPolarFulfilment(recorder({ orders }));
		await onOrderPaid(payload(orderPayloadOf("ord_1")));
		await onOrderRefunded(
			payload(
				orderPayloadOf("ord_2", {
					checkout_id: null,
					customer: { external_id: null },
					product: null,
					product_id: null,
					refunded_amount: 100,
					refunded_tax_amount: 9,
					subscription: null,
					subscription_id: null,
				})
			)
		);
		expect(orders).toEqual([
			{
				billingReason: "purchase",
				checkoutId: "chk_1",
				currency: "usd",
				customer: { externalId: "user_1" },
				customerId: "cus_1",
				description: "Titan+",
				discountAmount: 0,
				discountId: null,
				id: "ord_1",
				metadata: { recipient_id: "user_2" },
				netAmount: 239,
				product: { metadata: { bonus_months: 2 }, name: "Titan+" },
				productId: "prod_1",
				refundedAmount: 0,
				refundedTaxAmount: 0,
				subscription: { recurringInterval: "month", recurringIntervalCount: 1 },
				subscriptionId: "sub_1",
				totalAmount: 260,
			},
			expect.objectContaining({
				checkoutId: null,
				customer: { externalId: null },
				product: null,
				productId: null,
				refundedAmount: 100,
				refundedTaxAmount: 9,
				subscription: null,
				subscriptionId: null,
			}),
		]);
	});

	test("a subscription reaches the billing code with real dates", async () => {
		const subs: PolarSubscription[] = [];
		registerPolarFulfilment(recorder({ subs }));
		await onSubscriptionUpdated(
			payload(
				subscriptionPayloadOf("sub_1", {
					cancel_at_period_end: true,
					modified_at: "2026-12-02T08:30:00.5Z",
				})
			)
		);
		expect(subs).toEqual([
			{
				cancelAtPeriodEnd: true,
				createdAt: new Date("2026-12-01T10:00:00.123Z"),
				currentPeriodEnd: new Date("2027-01-01T10:00:00Z"),
				currentPeriodStart: new Date("2026-12-01T10:00:00Z"),
				customer: { externalId: "user_1" },
				id: "sub_1",
				modifiedAt: new Date("2026-12-02T08:30:00.500Z"),
				productId: "prod_1",
				status: "active",
			},
		]);
	});

	test("a payload without an amount or with a bad date fails and is reported", async () => {
		const failures: unknown[] = [];
		const orders: PolarOrder[] = [];
		const subs: PolarSubscription[] = [];
		registerPolarFulfilment({
			...recorder({ orders, subs }),
			onFailure: (failure) => {
				failures.push(failure);
			},
		});
		await expect(
			onOrderPaid(payload(orderPayloadOf("ord_1", { net_amount: undefined })))
		).rejects.toThrow("net_amount");
		await expect(
			onSubscriptionActive(
				payload(subscriptionPayloadOf("sub_1", { current_period_end: "soon" }))
			)
		).rejects.toThrow("current_period_end");
		expect(failures).toEqual([
			{ event: "order.paid", id: "ord_1" },
			{ event: "subscription.active", id: "sub_1" },
		]);
		expect([...orders, ...subs]).toEqual([]);
	});
});
