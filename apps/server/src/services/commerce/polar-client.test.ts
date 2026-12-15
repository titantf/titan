// The renewal-stop gateway over Polar's subscriptions API: it lists every
// page, only ever sends cancel-at-period-end, and turns Polar's "already
// cancelled" and "not found" answers into outcomes while anything else
// (Polar down) is thrown for a retry. No network: a fake subscriptions API.
import { describe, expect, test } from "bun:test";

import {
	POLAR_CALL_TIMEOUT_MS,
	type PolarSubscriptionsApi,
	polarRenewalGateway,
} from "./polar-client";

const END = new Date("2027-01-07T00:00:00.000Z");

const sub = (id: string, fields: Record<string, unknown> = {}) => ({
	cancelAtPeriodEnd: false,
	currentPeriodEnd: END,
	id,
	status: "active",
	...fields,
});

/** An error the way the Polar SDK names it (its classes set `name`). */
const polarError = (name: string, message = name) =>
	Object.assign(new Error(message), { name });

function fakeApi(options: {
	pages?: ReturnType<typeof sub>[][];
	updateError?: Error;
}) {
	const listed: unknown[] = [];
	const updated: unknown[] = [];
	const callOptions: unknown[] = [];
	const api: PolarSubscriptionsApi = {
		list: (request, callOption) => {
			listed.push(request);
			callOptions.push(callOption);
			const pages = (options.pages ?? [[]]).map((items) => ({
				result: { items },
			}));
			// The SDK's page iterator: one page per step, fetched lazily.
			return Promise.resolve({
				[Symbol.asyncIterator]: () => {
					let next = 0;
					return {
						next: () => {
							const page = pages[next];
							next += 1;
							return Promise.resolve(
								page
									? { done: false as const, value: page }
									: { done: true as const, value: undefined }
							);
						},
					};
				},
			});
		},
		update: (request, callOption) => {
			updated.push(request);
			callOptions.push(callOption);
			if (options.updateError) {
				return Promise.reject(options.updateError);
			}
			return Promise.resolve(sub(request.id, { cancelAtPeriodEnd: true }));
		},
	};
	return { api, callOptions, listed, updated };
}

describe("polarRenewalGateway", () => {
	test("lists the customer's active subscriptions by external id, every page", async () => {
		const { api, listed } = fakeApi({
			pages: [
				[sub("sub_1"), sub("sub_2", { cancelAtPeriodEnd: true })],
				[sub("sub_3")],
			],
		});
		const found = await polarRenewalGateway(api).activeSubscriptions("user_1");
		expect(listed).toEqual([
			{ active: true, externalCustomerId: "user_1", limit: 100 },
		]);
		expect(found.map((s) => [s.id, s.cancelAtPeriodEnd])).toEqual([
			["sub_1", false],
			["sub_2", true],
			["sub_3", false],
		]);
	});

	test("sends only cancel-at-period-end (no revoke) and reports the period end", async () => {
		const { api, updated } = fakeApi({});
		const result = await polarRenewalGateway(api).endAtPeriodEnd("sub_1");
		expect(updated).toEqual([
			{ id: "sub_1", subscriptionUpdate: { cancelAtPeriodEnd: true } },
		]);
		expect(result).toEqual({ currentPeriodEnd: END, outcome: "set_to_end" });
	});

	test("Polar says already cancelled: an outcome, not a failure", async () => {
		const { api } = fakeApi({
			updateError: polarError("AlreadyCanceledSubscription"),
		});
		expect(await polarRenewalGateway(api).endAtPeriodEnd("sub_1")).toEqual({
			currentPeriodEnd: null,
			outcome: "already_ending",
		});
	});

	test("Polar does not know the subscription: recorded as gone", async () => {
		const { api } = fakeApi({ updateError: polarError("ResourceNotFound") });
		expect(await polarRenewalGateway(api).endAtPeriodEnd("sub_1")).toEqual({
			currentPeriodEnd: null,
			outcome: "gone",
		});
	});

	test("both calls carry the 20 s timeout", async () => {
		expect(POLAR_CALL_TIMEOUT_MS).toBe(20_000);
		const { api, callOptions } = fakeApi({ pages: [[sub("sub_1")]] });
		const gateway = polarRenewalGateway(api);
		await gateway.activeSubscriptions("user_1");
		await gateway.endAtPeriodEnd("sub_1");
		expect(callOptions).toEqual([{ timeoutMs: 20_000 }, { timeoutMs: 20_000 }]);
	});

	test("Polar down, locked or refusing: thrown, so the stop is retried", async () => {
		for (const name of ["ConnectionError", "SubscriptionLocked", "SDKError"]) {
			const { api } = fakeApi({ updateError: polarError(name, "Polar 503") });
			// biome-ignore lint/performance/noAwaitInLoops: one case at a time
			await expect(
				polarRenewalGateway(api).endAtPeriodEnd("sub_1")
			).rejects.toThrow("Polar 503");
		}
		const down: PolarSubscriptionsApi = {
			list: () => Promise.reject(polarError("ConnectionError", "offline")),
			update: () => Promise.reject(new Error("unused")),
		};
		await expect(
			polarRenewalGateway(down).activeSubscriptions("user_1")
		).rejects.toThrow("offline");
	});
});
