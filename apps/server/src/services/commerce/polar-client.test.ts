// The renewal-stop gateway over Polar's subscriptions API: it lists every
// page, only ever sends cancel-at-period-end, and turns Polar's "already
// cancelled" and "not found" answers into outcomes while anything else
// (Polar down) is thrown for a retry. A fake subscriptions API, and the real
// SDK on a local server for Polar's refusals.
import { describe, expect, test } from "bun:test";

import { createPolarClient } from "@hype/auth/lib/payments";
import { serve } from "bun";

import {
	POLAR_CALL_TIMEOUT_MS,
	type PolarSubscriptionsApi,
	polarRenewalGateway,
} from "./polar-client";

const END = new Date("2027-01-07T00:00:00.000Z");

const sub = (id: string, fields: Record<string, unknown> = {}) => ({
	cancel_at_period_end: false,
	current_period_end: END.toISOString(),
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
		// The SDK's iterator: every subscription, page after page.
		async *iterList(query, callOption) {
			listed.push(query);
			callOptions.push(callOption);
			await Promise.resolve();
			yield* (options.pages ?? []).flat();
		},
		update: (id, body, callOption) => {
			updated.push([id, body]);
			callOptions.push(callOption);
			if (options.updateError) {
				return Promise.reject(options.updateError);
			}
			return Promise.resolve(sub(id, { cancel_at_period_end: true }));
		},
	};
	return { api, callOptions, listed, updated };
}

/** Stop a subscription through the real SDK; Polar refuses with `code`. */
async function refusedWith(status: number, code: string) {
	const server = serve({
		fetch: () => Response.json({ detail: code, error: code }, { status }),
		hostname: "127.0.0.1",
		port: 0,
	});
	try {
		const { subscriptions } = createPolarClient(
			{ POLAR_ACCESS_TOKEN: "test-only", POLAR_SERVER: "sandbox" },
			`http://127.0.0.1:${server.port}`
		);
		return await polarRenewalGateway(subscriptions).endAtPeriodEnd("sub_1");
	} finally {
		server.stop(true);
	}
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
		expect(updated).toEqual([["sub_1", { cancel_at_period_end: true }]]);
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

	test("the real SDK's refusals: already cancelled and gone are outcomes", async () => {
		expect(await refusedWith(403, "AlreadyCanceledSubscription")).toEqual({
			currentPeriodEnd: null,
			outcome: "already_ending",
		});
		expect(await refusedWith(404, "ResourceNotFound")).toEqual({
			currentPeriodEnd: null,
			outcome: "gone",
		});
	});

	test("the real SDK's other refusals are thrown for a retry", async () => {
		await expect(refusedWith(403, "PaymentNotReady")).rejects.toMatchObject({
			name: "SubscriptionsUpdate403Error",
		});
		await expect(refusedWith(409, "SubscriptionLocked")).rejects.toMatchObject({
			name: "SubscriptionsUpdate409Error",
		});
	});

	test("both calls carry the 20 s timeout", async () => {
		expect(POLAR_CALL_TIMEOUT_MS).toBe(20_000);
		const { api, callOptions } = fakeApi({ pages: [[sub("sub_1")]] });
		const gateway = polarRenewalGateway(api);
		await gateway.activeSubscriptions("user_1");
		await gateway.endAtPeriodEnd("sub_1");
		expect(callOptions).toEqual([{ timeout: 20 }, { timeout: 20 }]);
	});

	test("Polar down, locked or refusing: thrown, so the stop is retried", async () => {
		for (const name of [
			"PolarNetworkError",
			"SubscriptionLocked",
			"PolarServerError",
		]) {
			const { api } = fakeApi({ updateError: polarError(name, "Polar 503") });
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
