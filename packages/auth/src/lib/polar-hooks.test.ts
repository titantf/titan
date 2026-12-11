// The Polar webhook handlers must fail (so Polar redelivers) until the API
// server registered its fulfilment, then delegate each event unchanged.
import { describe, expect, test } from "bun:test";
import type { PolarFulfilment } from "./polar-hooks";
import {
	onCustomerStateChanged,
	onOrderPaid,
	onOrderRefunded,
	onSubscriptionActive,
	onSubscriptionCanceled,
	onSubscriptionRevoked,
	registerPolarFulfilment,
} from "./polar-hooks";

const payload = (data: unknown) => ({ data }) as never;

describe("polar hooks", () => {
	test("throw while no fulfilment is registered (customer state is optional)", async () => {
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
				calls.push(["paid", order]);
				return Promise.resolve();
			},
			orderRefunded: (order) => {
				calls.push(["refunded", order]);
				return Promise.resolve();
			},
			subscriptionChanged: (sub, event) => {
				calls.push([event, sub]);
				return Promise.resolve();
			},
		};
		registerPolarFulfilment(impl);
		await onOrderPaid(payload("o"));
		await onOrderRefunded(payload("r"));
		await onSubscriptionActive(payload("a"));
		await onSubscriptionCanceled(payload("c"));
		await onSubscriptionRevoked(payload("v"));
		await onCustomerStateChanged(payload("s"));
		expect(calls).toEqual([
			["paid", "o"],
			["refunded", "r"],
			["active", "a"],
			["canceled", "c"],
			["revoked", "v"],
		]);
	});
});
