import { describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";

import {
	validateEvent,
	WebhookVerificationError,
} from "@polar-sh/sdk/webhooks";

import { withSdkSignature } from "./polar-signature";

const KEY = Buffer.alloc(32, 7);
const SECRET = `whsec_${KEY.toString("base64")}`;
const BODY = JSON.stringify({ data: {}, type: "titan.test" });

function signed(key: Buffer, body = BODY, sentBody = body) {
	const id = "evt_1";
	const timestamp = String(Math.floor(Date.now() / 1000));
	const signature = createHmac("sha256", key)
		.update(`${id}.${timestamp}.${body}`)
		.digest("base64");
	return new Request("https://titan.test/api/auth/polar/webhooks", {
		body: sentBody,
		headers: {
			"webhook-id": id,
			"webhook-signature": `v1,${signature}`,
			"webhook-timestamp": timestamp,
		},
		method: "POST",
	});
}

/** True when the SDK takes the signature (it then refuses the made-up type). */
async function isTaken(request: Request) {
	const ready = await withSdkSignature(request, SECRET);
	try {
		validateEvent(
			await ready.text(),
			Object.fromEntries(ready.headers),
			SECRET
		);
	} catch (error) {
		return !(error instanceof WebhookVerificationError);
	}
	return true;
}

describe("Polar webhook signatures", () => {
	test("an event signed with a new secret is taken", async () => {
		expect(await isTaken(signed(KEY))).toBe(true);
	});

	test("an event signed the older way is still taken", async () => {
		expect(await isTaken(signed(Buffer.from(SECRET, "utf8")))).toBe(true);
	});

	test("a wrong key or a changed body is refused", async () => {
		expect(await isTaken(signed(Buffer.alloc(32, 8)))).toBe(false);
		expect(await isTaken(signed(KEY, BODY, `${BODY} `))).toBe(false);
	});
});
