// Renewals paid days after the renewal day whose webhook never came: staff are
// told once, and nothing is delivered. Polar and Discord are fakes: nothing
// here reaches them.
import { beforeEach, describe, expect, test } from "bun:test";
import {
	CheckoutIntentModel,
	DiscordFeedPostModel,
	DonationModel,
	mongoose,
	PaymentOrderModel,
} from "@hype/db";

import { runLateRenewals } from "../../jobs/recover-card-orders";
import {
	LATE_RENEWAL_WINDOW_MS,
	lateRenewalMessage,
	reportLateRenewals,
	WEBHOOK_TRIES_MS,
} from "./late-renewals";
import {
	type PolarOrderRow,
	type PolarOrdersApi,
	RECOVER_WINDOW_MS,
} from "./recover-orders";
import { makeUser, type Oid, setupTestDb } from "./test-helpers";

setupTestDb("late-renewals");

const WEBHOOK = "https://discord.com/api/webhooks/1/test";
const MINUTE_MS = 60_000;
const now = new Date();
const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
const newId = (prefix: string) =>
	`${prefix}_${new mongoose.Types.ObjectId().toHexString()}`;

/** Discord taking every post. */
function discord() {
	const bodies: string[] = [];
	const fetchImpl = (_url: string, init: RequestInit) => {
		bodies.push(String(init.body));
		return Promise.resolve(Response.json({ id: "42" }));
	};
	return { bodies, deps: { fetchImpl, webhook: WEBHOOK } };
}

/** Polar's list of paid orders; keeps what it was asked. */
function fakeOrders(rows: PolarOrderRow[]) {
	const queries: Parameters<PolarOrdersApi["iterList"]>[0][] = [];
	const api: PolarOrdersApi = {
		async *iterList(query) {
			queries.push(query);
			yield* await Promise.resolve(rows);
		},
	};
	return { api, queries };
}

/** A Titan+ renewal that was paid yesterday, as Polar's API lists it. */
const renewal = (
	userId: Oid,
	checkoutId: string,
	fields: Record<string, unknown> = {}
): PolarOrderRow =>
	({
		billing_reason: "subscription_cycle",
		checkout_id: null,
		currency: "usd",
		customer: { email: "player@example.com", external_id: String(userId) },
		customer_id: "cus_test",
		description: "Titan+",
		discount_amount: 0,
		discount_id: null,
		id: newId("ord"),
		metadata: {},
		modified_at: ago(24 * 60 * MINUTE_MS),
		net_amount: 239,
		product: { metadata: {}, name: "Titan+" },
		product_id: "prod_plus",
		refunded_amount: 0,
		refunded_tax_amount: 0,
		status: "paid",
		subscription: {
			checkout_id: checkoutId,
			recurring_interval: "month",
			recurring_interval_count: 1,
		},
		subscription_id: newId("sub"),
		total_amount: 239,
		...fields,
	}) as unknown as PolarOrderRow;

async function checkoutOf(userId: Oid): Promise<string> {
	const polarCheckoutId = newId("co");
	await CheckoutIntentModel.create({
		polarCheckoutId,
		slug: "titan-plus",
		userId,
	});
	return polarCheckoutId;
}

const payment = (
	polarOrderId: string,
	status: "failed" | "fulfilled" | "processing" | "refunded"
) => ({
	amountCents: 239,
	currency: "usd",
	polarOrderId,
	polarProductId: "prod_plus",
	productName: "Titan+",
	slug: "titan-plus",
	status,
});

beforeEach(async () => {
	await Promise.all([
		CheckoutIntentModel.deleteMany({}),
		DiscordFeedPostModel.deleteMany({}),
		PaymentOrderModel.deleteMany({}),
	]);
});

describe("a renewal paid late that never reached us", () => {
	test("is told to staff once, and nothing is delivered", async () => {
		const u = await makeUser();
		const order = renewal(u, await checkoutOf(u));
		const { api, queries } = fakeOrders([order]);
		const { bodies, deps } = discord();
		const first = await reportLateRenewals({ api, deps, now });
		expect(first).toEqual({ told: [order.id], unsettled: [] });
		expect(queries[0]).toMatchObject({
			created_after: ago(LATE_RENEWAL_WINDOW_MS),
			created_before: ago(RECOVER_WINDOW_MS),
			product_billing_type: "recurring",
			status: "paid",
		});
		const second = await reportLateRenewals({ api, deps, now });
		expect(second).toEqual({ told: [], unsettled: [] });
		expect(bodies).toHaveLength(1);
		expect(bodies[0]).toContain(order.id);
		expect(await DonationModel.countDocuments({ userId: u })).toBe(0);
		expect(await PaymentOrderModel.countDocuments({})).toBe(0);
	});

	test("the message has the order and amount, and nothing of the player", async () => {
		const u = await makeUser();
		const { bodies, deps } = discord();
		await reportLateRenewals({
			api: fakeOrders([renewal(u, await checkoutOf(u))]).api,
			deps,
			now,
		});
		expect(bodies[0]).toContain("Titan+");
		expect(bodies[0]).toContain("2.39 USD");
		expect(bodies[0]).not.toContain("player@example.com");
		expect(bodies[0]).not.toContain(String(u));
	});

	test("one left half handled counts too", async () => {
		const u = await makeUser();
		const order = renewal(u, await checkoutOf(u));
		await PaymentOrderModel.create(payment(order.id, "processing"));
		const { told } = await reportLateRenewals({
			api: fakeOrders([order]).api,
			deps: discord().deps,
			now,
		});
		expect(told).toEqual([order.id]);
	});

	test("one that cannot be read does not hide the next", async () => {
		const u = await makeUser();
		const checkoutId = await checkoutOf(u);
		const bad = renewal(u, checkoutId, { customer: null });
		const good = renewal(u, checkoutId);
		const found = await reportLateRenewals({
			api: fakeOrders([bad, good]).api,
			deps: discord().deps,
			now,
		});
		expect(found.told).toEqual([good.id]);
		expect(found.unsettled.map(({ id }) => id)).toEqual([bad.id]);
	});
});

describe("when staff could not be told in the channel", () => {
	test("a refused post is listed, once", async () => {
		const u = await makeUser();
		const order = renewal(u, await checkoutOf(u));
		const { api } = fakeOrders([order]);
		const deps = {
			fetchImpl: () => Promise.resolve(new Response("no", { status: 400 })),
			webhook: WEBHOOK,
		};
		const first = await reportLateRenewals({ api, deps, now });
		expect(first.told).toEqual([]);
		expect(first.unsettled.map(({ id }) => id)).toEqual([order.id]);
		const second = await reportLateRenewals({ api, deps, now });
		expect(second).toEqual({ told: [], unsettled: [] });
	});

	test("the job raises an alert, with the order and no player", async () => {
		const u = await makeUser();
		// A customer that cannot be read, so Discord is not asked.
		const order = renewal(u, await checkoutOf(u), { customer: null });
		const alerts: string[] = [];
		const told = await runLateRenewals(
			{
				alert: (...alert: unknown[]) => {
					alerts.push(JSON.stringify(alert));
					return Promise.resolve();
				},
				log: () => undefined,
				signal: new AbortController().signal,
			},
			fakeOrders([order]).api
		);
		expect(told).toBe(0);
		expect(alerts).toHaveLength(1);
		expect(alerts[0]).toContain(order.id);
		expect(alerts[0]).not.toContain(String(u));
	});
});

describe("staff hear nothing of", () => {
	test("orders that are not a late renewal of ours", async () => {
		const [u, other] = [await makeUser(), await makeUser()];
		const checkoutId = await checkoutOf(u);
		const rows = [
			renewal(u, checkoutId, { billing_reason: "subscription_create" }),
			renewal(u, checkoutId, { billing_reason: "purchase" }),
			renewal(u, checkoutId, { status: "refunded" }),
			// Polar may still be sending its webhook
			renewal(u, checkoutId, {
				modified_at: ago(WEBHOOK_TRIES_MS - MINUTE_MS),
			}),
			renewal(u, checkoutId, { total_amount: 0 }), // nothing was charged
			renewal(u, "co_elsewhere"), // a checkout we did not make
			renewal(other, checkoutId), // another customer than its buyer
		];
		const { bodies, deps } = discord();
		const found = await reportLateRenewals({
			api: fakeOrders(rows).api,
			deps,
			now,
		});
		expect(found).toEqual({ told: [], unsettled: [] });
		expect(bodies).toHaveLength(0);
	});

	test("renewals we have, delivered or already reported", async () => {
		const u = await makeUser();
		const checkoutId = await checkoutOf(u);
		const rows = (["fulfilled", "failed", "refunded"] as const).map(
			(status) => ({
				row: renewal(u, checkoutId),
				status,
			})
		);
		await PaymentOrderModel.create(
			rows.map(({ row, status }) => payment(row.id, status))
		);
		const { told } = await reportLateRenewals({
			api: fakeOrders(rows.map(({ row }) => row)).api,
			deps: discord().deps,
			now,
		});
		expect(told).toEqual([]);
	});

	test("anything on a server that never made a checkout", async () => {
		const { api, queries } = fakeOrders([]);
		await reportLateRenewals({ api, now });
		expect(queries).toHaveLength(0);
	});
});

test("an order without a product is named by its description", () => {
	const message = lateRenewalMessage({
		currency: "eur",
		description: "Titan+ month",
		id: "ord_x",
		product: null,
		totalAmount: 500,
	});
	expect(JSON.stringify(message)).toContain("Titan+ month");
	expect(JSON.stringify(message)).toContain("5.00 EUR");
});
