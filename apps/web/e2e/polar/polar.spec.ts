// Titan+ by card from the pay button to the refund (#1566), on Polar's sandbox
// with test cards. It needs a sandbox token, a product and a public address for
// the webhook, so it runs by hand only: .github/workflows/polar-sandbox.yml.
// A renewal takes Polar about 20 minutes; every test has a player of its own,
// so they run next to each other.
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";

import { ADULT_REQUIRED_CODE } from "@hype/contracts/age";
import { type Browser, expect, test } from "@playwright/test";

import { BASE_URL } from "../env";
import {
	addCard,
	CARD,
	cancelInPortal,
	cardState,
	deliveries,
	MONTH_MS,
	newPlayer,
	openPortal,
	type Player,
	plusOf,
	plusUntil,
	polar,
	RENEWAL,
	renewNow,
	SOON,
	shoot,
	subscribe,
} from "./kit";

const DAY_MS = MONTH_MS / 30;
/** Where the API sends its mail in this suite (scripts/e2e.ts). */
const MAIL_PORT = 3199;
const PRICE = "$2.39 per month";
const RENEWS = /^Titan\+ renews on /;
const CANCELLED =
	/^Cancelled: your card is not charged again\. Your paid month runs until /;
const REFUSED = /^The last payment did not go through\. Update your card /;

test.describe.configure({ mode: "parallel" });
test.setTimeout(10 * 60_000);

interface Mail {
	subject: string;
	text: string;
	to: string;
}

/** Stands in for the mail service and keeps what the API sends. */
async function mailbox() {
	const mails: Mail[] = [];
	const server = createServer((req, res) => {
		let body = "";
		req.on("data", (chunk) => {
			body += chunk;
		});
		req.on("end", () => {
			mails.push(JSON.parse(body) as Mail);
			res.setHeader("content-type", "application/json");
			res.end(JSON.stringify({ emailId: randomUUID() }));
		});
	});
	await new Promise<void>((resolve, reject) => {
		server.once("error", reject);
		server.listen(MAIL_PORT, "127.0.0.1", resolve);
	});
	return { close: () => server.close(), mails };
}

/** A player with a first paid month, and what the site stored about it. */
async function subscriber(browser: Browser, key: string, country = "SG") {
	const player = await newPlayer(browser, key);
	expect(await plusOf(player)).toMatchObject({
		active: false,
		firstTimeOffer: true,
	});
	await subscribe(player, country);
	await expect
		.poll(() => cardState(key).subscription?.status, SOON)
		.toBe("active");
	const { payments, subscription } = cardState(key);
	expect(payments).toHaveLength(1);
	const [payment] = payments;
	if (!(payment && subscription)) {
		throw new Error(`${key} has no payment`);
	}
	expect(payment).toMatchObject({
		billingReason: "subscription_create",
		status: "fulfilled",
	});
	return {
		payment,
		player,
		subscriptionId: subscription.polarSubscriptionId,
		until: await plusUntil(player),
	};
}

/** What /billing says about the card subscription. */
async function expectBilling({ page }: Player, text: RegExp) {
	await page.goto("/billing");
	await expect(page.getByText(text)).toBeVisible();
}

/** Every message of Polar about `id` got a good answer, at the first try. */
async function expectAnswered(types: readonly string[], id: string) {
	const sent = await Promise.all(types.map((type) => deliveries(type, id)));
	for (const [index, tries] of sent.entries()) {
		expect(tries.length, types[index]).toBeGreaterThan(0);
		expect(
			tries.map(({ http_code, succeeded }) => ({ http_code, succeeded })),
			types[index]
		).toEqual(
			tries.map(() => ({ http_code: expect.any(Number), succeeded: true }))
		);
	}
}

test("a player under 18 can not pay by card", async ({ browser }) => {
	const player = await newPlayer(browser, "u09", "under18");
	const { page } = player;
	const res = await page.request.post("/api/commerce/checkout", {
		data: { recipientId: null, slug: "titan-plus" },
		headers: { "idempotency-key": randomUUID(), origin: BASE_URL },
	});
	expect(res.status()).toBe(403);
	const { error } = (await res.json()) as { error: { code: string } };
	expect(error.code).toBe(ADULT_REQUIRED_CODE);

	await page.goto("/plus");
	await expect(page.getByText(PRICE)).toBeVisible();
	await expect(
		page.getByRole("button", { exact: true, name: "Subscribe" })
	).toHaveCount(0);
	await shoot(page, "01-under-18");
	expect(cardState("u09").payments).toHaveLength(0);
});

test("pay, receipt, the same webhook twice, cancel", async ({ browser }) => {
	const mail = await mailbox();
	const visitor = await newPlayer(browser, "u10");
	await visitor.page.goto("/plus");
	await expect(visitor.page.getByText(PRICE)).toBeVisible();
	await visitor.page.getByText(PRICE).scrollIntoViewIfNeeded();
	await shoot(visitor.page, "02-plus-card");
	await visitor.context.close();

	const { payment, player, subscriptionId, until } = await subscriber(
		browser,
		"u10"
	);
	const { page } = player;
	await shoot(page, "03-paid");
	// One paid month and the bonus month of a first subscription.
	expect(until - Date.now()).toBeGreaterThan(58 * DAY_MS);
	expect(until - Date.now()).toBeLessThan(64 * DAY_MS);
	expect((await plusOf(player)).firstTimeOffer).toBe(false);

	const receipts = () => mail.mails.filter(({ to }) => to === player.email);
	await expect.poll(() => receipts().length, SOON).toBeGreaterThan(0);
	const total = (payment.amountCents / 100).toFixed(2);
	expect(receipts().some(({ text }) => text.includes(total))).toBe(true);

	const [paid] = await deliveries("order.paid", payment.polarOrderId);
	if (!paid) {
		throw new Error("Polar has no order.paid for this order");
	}
	await polar("POST", `/webhooks/events/${paid.webhook_event.id}/redeliver`);
	await expect
		.poll(
			async () => (await deliveries("order.paid", payment.polarOrderId)).length,
			SOON
		)
		.toBeGreaterThan(1);
	expect(await plusUntil(player)).toBe(until);
	expect(cardState("u10")).toMatchObject({
		payments: [{ status: "fulfilled" }],
		receipts: 1,
	});

	await expectBilling(player, RENEWS);
	await shoot(page, "04-billing");
	await cancelInPortal(player);
	await expect
		.poll(() => cardState("u10").subscription?.cancelAtPeriodEnd, SOON)
		.toBe(true);
	await expectBilling(player, CANCELLED);
	await shoot(page, "05-billing-cancelled");
	// The paid time stays, and the portal still opens for the receipts.
	expect(await plusUntil(player)).toBe(until);
	await openPortal(player);
	await expectAnswered(["order.paid"], payment.polarOrderId);
	await expectAnswered(
		["subscription.active", "subscription.canceled"],
		subscriptionId
	);
	mail.close();
});

test("a renewal adds one month, without a bonus", async ({ browser }) => {
	test.setTimeout(45 * 60_000);
	const { player, subscriptionId, until } = await subscriber(browser, "u11");
	await renewNow(subscriptionId);
	await expect
		.poll(() => cardState("u11").payments.length, RENEWAL)
		.toBeGreaterThan(1);
	await expect.poll(() => plusUntil(player), SOON).toBeGreaterThan(until);
	const added = (await plusUntil(player)) - until;
	expect(added).toBeGreaterThan(27 * DAY_MS);
	expect(added).toBeLessThan(32 * DAY_MS);

	const { payments } = cardState("u11");
	expect(payments).toHaveLength(2);
	expect(payments[1]).toMatchObject({
		billingReason: "subscription_cycle",
		status: "fulfilled",
	});
	await expectBilling(player, RENEWS);
	await expectAnswered(["order.paid"], payments[1]?.polarOrderId ?? "");
});

test("a refused renewal gives nothing and takes nothing", async ({
	browser,
}) => {
	test.setTimeout(45 * 60_000);
	const { player, subscriptionId, until } = await subscriber(browser, "u13");
	await addCard(player, CARD.refused);
	await renewNow(subscriptionId);
	await expect
		.poll(() => cardState("u13").subscription?.status, RENEWAL)
		.toBe("past_due");
	expect(await plusUntil(player)).toBe(until);
	expect(cardState("u13").payments).toHaveLength(1);
	await expectBilling(player, REFUSED);
	await shoot(player.page, "06-billing-refused");

	// Polar gives up after its last try: the first paid months stay.
	await polar("DELETE", `/subscriptions/${subscriptionId}`);
	await expect
		.poll(() => cardState("u13").subscription?.status, SOON)
		.toBe("revoked");
	expect(await plusUntil(player)).toBe(until);
	await expectAnswered(["subscription.revoked"], subscriptionId);
});

test("a full refund takes Titan+ back, tax included", async ({ browser }) => {
	const { payment, player, subscriptionId } = await subscriber(
		browser,
		"u14",
		"DE"
	);
	const order = await polar<{ net_amount: number; tax_amount: number }>(
		"GET",
		`/orders/${payment.polarOrderId}`
	);
	expect(order.tax_amount).toBeGreaterThan(0);
	await polar("POST", "/refunds/", {
		amount: order.net_amount,
		order_id: payment.polarOrderId,
		reason: "customer_request",
	});
	await expect
		.poll(() => cardState("u14").payments[0]?.status, SOON)
		.toBe("refunded");
	expect(cardState("u14").payments[0]?.refundedCents).toBe(payment.amountCents);
	expect((await plusOf(player)).active).toBe(false);

	await polar("DELETE", `/subscriptions/${subscriptionId}`);
	await expect
		.poll(() => cardState("u14").subscription?.status, SOON)
		.toBe("revoked");
	expect((await plusOf(player)).active).toBe(false);
	await expectAnswered(["order.refunded"], payment.polarOrderId);
	await expectAnswered(["subscription.revoked"], subscriptionId);
});
