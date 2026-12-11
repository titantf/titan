// admin-02: the balance form's one-key-per-attempt reaches the server as the
// Idempotency-Key header (the ledger reference); a body field is stripped by
// balanceInputSchema and every click used to get a fresh header key.
import { describe, expect, test } from "bun:test";

import { balanceRequest } from "./balance-request";

describe("balanceRequest", () => {
	test("retries of one attempt carry the same Idempotency-Key header", () => {
		const body = { amount: 500, currency: "gems", note: "refund" };
		const first = balanceRequest("u1", body, "key-1");
		const retry = balanceRequest("u1", body, "key-1");
		expect(first[0]).toBe("/api/admin/users/u1/balance");
		expect(first[2].idempotencyKey).toBe("key-1");
		expect(retry[2].idempotencyKey).toBe(first[2].idempotencyKey);
		expect("idempotencyKey" in first[1]).toBe(false);
	});
});
