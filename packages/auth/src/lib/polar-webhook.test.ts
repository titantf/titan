// A Polar webhook through the real plugin: a signed order reaches the billing
// code, a forged or changed one does not, and a failed one is not confirmed,
// so Polar sends it again. Polar signs with the decoded base64 part of secrets
// made since 8 September 2026, and with the bytes of the whole secret before.
import { beforeEach, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";

import { polar, webhooks } from "@polar-sh/better-auth";
import { betterAuth } from "better-auth";

import { createPolarCoreClient } from "./payments";
import { onOrderPaid, registerPolarFulfilment } from "./polar-hooks";
import { orderPayloadOf } from "./polar-testing";

const KEY = Buffer.alloc(32, 7);
const SECRET = `whsec_${KEY.toString("base64")}`;
const BASE = "http://localhost:3000";

const auth = betterAuth({
	baseURL: BASE,
	plugins: [
		polar({
			client: createPolarCoreClient({}),
			createCustomerOnSignUp: false,
			use: [webhooks({ onOrderPaid, secret: SECRET })],
		}),
	],
	secret: "test-secret-test-secret-test-secret-123",
});

const bodyOf = (data: unknown, type = "order.paid") =>
	JSON.stringify({ data, timestamp: new Date().toISOString(), type });

/** Send `body` signed with `key`; the status Polar gets back. */
async function send(key: Buffer, body: string, sentBody = body) {
	const id = "evt_1";
	const timestamp = String(Math.floor(Date.now() / 1000));
	const signature = createHmac("sha256", key)
		.update(`${id}.${timestamp}.${body}`)
		.digest("base64");
	const res = await auth.handler(
		new Request(`${BASE}/api/auth/polar/webhooks`, {
			body: sentBody,
			headers: {
				"content-type": "application/json",
				"webhook-id": id,
				"webhook-signature": `v1,${signature}`,
				"webhook-timestamp": timestamp,
			},
			method: "POST",
		})
	);
	return res.status;
}

describe("Polar webhooks", () => {
	const paid: [id: string, netAmount: number][] = [];

	beforeEach(() => {
		paid.length = 0;
		registerPolarFulfilment({
			orderPaid: (order) => {
				paid.push([order.id, order.netAmount]);
				return Promise.resolve();
			},
			orderRefunded: () => Promise.resolve(),
			subscriptionChanged: () => Promise.resolve(),
		});
	});

	test("an order signed with a new secret is delivered", async () => {
		expect(await send(KEY, bodyOf(orderPayloadOf("ord_1")))).toBe(200);
		expect(paid).toEqual([["ord_1", 239]]);
	});

	test("an order signed the older way is delivered too", async () => {
		const older = Buffer.from(SECRET, "utf8");
		expect(await send(older, bodyOf(orderPayloadOf("ord_2")))).toBe(200);
		expect(paid).toEqual([["ord_2", 239]]);
	});

	test("a wrong key or a changed body is refused", async () => {
		const body = bodyOf(orderPayloadOf("ord_3"));
		expect(await send(Buffer.alloc(32, 8), body)).toBe(403);
		expect(await send(KEY, body, body.replace("239", "999"))).toBe(403);
		expect(paid).toEqual([]);
	});

	test("an order without its amount is not confirmed", async () => {
		const body = bodyOf(orderPayloadOf("ord_4", { net_amount: null }));
		expect(await send(KEY, body)).toBeGreaterThanOrEqual(400);
		expect(paid).toEqual([]);
	});

	test("an event type the SDK does not know is confirmed and ignored", async () => {
		expect(await send(KEY, bodyOf({}, "titan.test"))).toBe(200);
		expect(paid).toEqual([]);
	});
});
