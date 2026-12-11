// The renewal-stop gateway over Polar's subscriptions API: it lists every
// page, only ever sends cancel-at-period-end, and turns Polar's "already
// cancelled" and "not found" answers into outcomes while anything else
// (Polar down) is thrown for a retry. No network: a fake subscriptions API.
import { describe, expect, test } from "bun:test";
import type { PolarSubscriptionsApi } from "./polar-client";
import { POLAR_CALL_TIMEOUT_MS, polarRenewalGateway } from "./polar-client";

const END = new Date("2027-01-07T00:00:00.000Z");

const sub = (id: string, fields: Record<string, unknown> = {}) => ({
	cancel_at_period_end: false,
	current_period_end: END.toISOString(),
	id,
	status: "active",
	...fields,
});

/** An error the way the Polar SDK throws it: a class name and, for a 4xx, the body. */
const polarError = (
	name: string,
	message = name,
	body?: { detail: string; error: string }
) => Object.assign(new Error(message), { name }, body ? { error: body } : {});

/** Polar's 403 / 404 answers to a subscription update (SDK 1.x classes). */
const alreadyCanceled = () =>
	polarError("SubscriptionsUpdate403Error", "403", {
		detail:
			"This subscription is already canceled or will be at the end of the period.",
		error: "AlreadyCanceledSubscription",
	});
const notFound = () =>
	polarError("ResourceNotFound", "404", {
		detail: "Not found",
		error: "ResourceNotFound",
	});

function fakeApi(options: {
	pages?: ReturnType<typeof sub>[][];
	updateError?: Error;
}) {
	const listed: unknown[] = [];
	const updated: unknown[] = [];
	const callOptions: unknown[] = [];
	const api: PolarSubscriptionsApi = {
		iterList: (query, callOption) => {
			listed.push(query);
			callOptions.push(callOption);
			// The SDK's iterator yields items, fetching a page when it runs out.
			const items = (options.pages ?? [[]]).flat();
			return {
				[Symbol.asyncIterator]: () => {
					let next = 0;
					return {
						next: () => {
							const item = items[next];
							next += 1;
							return Promise.resolve(
								item
									? { done: false as const, value: item }
									: { done: true as const, value: undefined }
							);
						},
					};
				},
			};
		},
		update: (id, body, callOption) => {
			updated.push({ body, id });
			callOptions.push(callOption);
			if (options.updateError) {
				return Promise.reject(options.updateError);
			}
			return Promise.resolve(sub(id, { cancel_at_period_end: true }));
		},
	};
	return { api, callOptions, listed, updated };
}

describe("polarRenewalGateway", () => {
	test("lists the customer's active subscriptions by external id, every page", async () => {
		const { api, listed } = fakeApi({
			pages: [
				[sub("sub_1"), sub("sub_2", { cancel_at_period_end: true })],
				[sub("sub_3")],
			],
		});
		const found = await polarRenewalGateway(api).activeSubscriptions("user_1");
		expect(listed).toEqual([
			{ active: true, external_customer_id: "user_1", limit: 100 },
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
			{ body: { cancel_at_period_end: true }, id: "sub_1" },
		]);
		expect(result).toEqual({ currentPeriodEnd: END, outcome: "set_to_end" });
	});

	test("Polar says already cancelled: an outcome, not a failure", async () => {
		const { api } = fakeApi({
			updateError: alreadyCanceled(),
		});
		expect(await polarRenewalGateway(api).endAtPeriodEnd("sub_1")).toEqual({
			currentPeriodEnd: null,
			outcome: "already_ending",
		});
	});

	test("Polar does not know the subscription: recorded as gone", async () => {
		const { api } = fakeApi({ updateError: notFound() });
		expect(await polarRenewalGateway(api).endAtPeriodEnd("sub_1")).toEqual({
			currentPeriodEnd: null,
			outcome: "gone",
		});
	});

	test("both calls carry the 20 s timeout (the SDK counts seconds)", async () => {
		expect(POLAR_CALL_TIMEOUT_MS).toBe(20_000);
		const { api, callOptions } = fakeApi({ pages: [[sub("sub_1")]] });
		const gateway = polarRenewalGateway(api);
		await gateway.activeSubscriptions("user_1");
		await gateway.endAtPeriodEnd("sub_1");
		expect(callOptions).toEqual([{ timeout: 20 }, { timeout: 20 }]);
	});

	test("Polar down, locked or refusing: thrown, so the stop is retried", async () => {
		const refusals = [
			polarError("PolarNetworkError", "Polar 503"),
			polarError("PolarServerError", "Polar 503"),
			polarError("SubscriptionsUpdate409Error", "Polar 503", {
				detail: "Locked",
				error: "SubscriptionLocked",
			}),
			polarError("SubscriptionsUpdate403Error", "Polar 503", {
				detail: "Inactive",
				error: "InactiveSubscription",
			}),
		];
		for (const refusal of refusals) {
			const { api } = fakeApi({ updateError: refusal });
			// biome-ignore lint/performance/noAwaitInLoops: one case at a time
			await expect(
				polarRenewalGateway(api).endAtPeriodEnd("sub_1")
			).rejects.toThrow("Polar 503");
		}
		const down: PolarSubscriptionsApi = {
			iterList: () => ({
				[Symbol.asyncIterator]: () => ({
					next: () =>
						Promise.reject(polarError("PolarNetworkError", "offline")),
				}),
			}),
			update: () => Promise.reject(new Error("unused")),
		};
		await expect(
			polarRenewalGateway(down).activeSubscriptions("user_1")
		).rejects.toThrow("offline");
	});
});
