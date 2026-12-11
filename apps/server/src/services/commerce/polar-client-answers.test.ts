// Polar's answers to the renewal-stop calls, through the real Polar SDK
// pointed at a local server: the request shapes the gateway sends, every
// page of a list, and the 403 / 404 bodies that are outcomes, not failures.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { createPolarClient } from "@hype/auth/lib/payments";
import { serve } from "bun";

import { polarRenewalGateway } from "./polar-client";

const END = "2027-01-07T00:00:00Z";

const subscription = (id: string) => ({
	cancel_at_period_end: false,
	current_period_end: END,
	id,
	status: "active",
});

const json = (status: number, body: unknown) => Response.json(body, { status });

/** What the fake Polar answers to PATCH /v1/subscriptions/{id}, by id. */
const UPDATE_ANSWERS: Record<string, () => Response> = {
	sub_canceled: () =>
		json(403, {
			detail: "This subscription is already canceled.",
			error: "AlreadyCanceledSubscription",
		}),
	sub_inactive: () =>
		json(403, {
			detail: "This subscription is not active.",
			error: "InactiveSubscription",
		}),
	sub_missing: () =>
		json(404, { detail: "Not found", error: "ResourceNotFound" }),
};

let polar: ReturnType<typeof serve>;
const requests: { body: unknown; method: string; url: URL }[] = [];

beforeAll(() => {
	polar = serve({
		fetch: async (req) => {
			const url = new URL(req.url);
			const body = req.method === "GET" ? null : await req.json();
			requests.push({ body, method: req.method, url });
			if (req.method === "GET") {
				// Two pages: sub_1, sub_2 then sub_3.
				const page = Number(url.searchParams.get("page") ?? "1");
				return json(200, {
					items:
						page === 1
							? [subscription("sub_1"), subscription("sub_2")]
							: [subscription("sub_3")],
					pagination: { max_page: 2, total_count: 3 },
				});
			}
			const id = url.pathname.split("/").at(-1) ?? "";
			const answer = UPDATE_ANSWERS[id];
			if (answer) {
				return answer();
			}
			return json(200, {
				...subscription(id),
				cancel_at_period_end: true,
			});
		},
		hostname: "127.0.0.1",
		port: 0,
	});
});

afterAll(() => {
	polar.stop(true);
});

const gateway = () =>
	polarRenewalGateway(
		createPolarClient(
			{ POLAR_ACCESS_TOKEN: "test-only", POLAR_SERVER: "sandbox" },
			{ baseUrl: `http://127.0.0.1:${polar.port}` }
		).subscriptions
	);

describe("the renewal-stop gateway on the real Polar SDK", () => {
	test("lists active subscriptions by external customer id, every page", async () => {
		requests.length = 0;
		const found = await gateway().activeSubscriptions("user_1");
		expect(found.map((s) => s.id)).toEqual(["sub_1", "sub_2", "sub_3"]);
		expect(found[0]).toEqual({
			cancelAtPeriodEnd: false,
			currentPeriodEnd: new Date(END),
			id: "sub_1",
			status: "active",
		});
		const query = (page: string) => [
			"/v1/subscriptions/",
			expect.objectContaining({
				active: "true",
				external_customer_id: "user_1",
				limit: "100",
				page,
			}),
		];
		expect(
			requests.map((r) => [
				r.url.pathname,
				Object.fromEntries(r.url.searchParams),
			])
		).toEqual([query("1"), query("2")]);
	});

	test("sets cancel-at-period-end and reports the period end", async () => {
		requests.length = 0;
		expect(await gateway().endAtPeriodEnd("sub_1")).toEqual({
			currentPeriodEnd: new Date(END),
			outcome: "set_to_end",
		});
		expect(requests.map((r) => [r.method, r.url.pathname, r.body])).toEqual([
			["PATCH", "/v1/subscriptions/sub_1", { cancel_at_period_end: true }],
		]);
	});

	test("already cancelled (403) and unknown (404) are outcomes", async () => {
		expect(await gateway().endAtPeriodEnd("sub_canceled")).toEqual({
			currentPeriodEnd: null,
			outcome: "already_ending",
		});
		expect(await gateway().endAtPeriodEnd("sub_missing")).toEqual({
			currentPeriodEnd: null,
			outcome: "gone",
		});
	});

	test("any other refusal is thrown, so the stop is retried", async () => {
		await expect(
			gateway().endAtPeriodEnd("sub_inactive")
		).rejects.toMatchObject({
			name: "SubscriptionsUpdate403Error",
			statusCode: 403,
		});
	});
});
