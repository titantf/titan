// admin-02: the balance form's one-key-per-attempt reaches the server as the
// Idempotency-Key header (the ledger reference); a body field is stripped by
// balanceInputSchema and every click used to get a fresh header key.
import { describe, expect, test } from "bun:test";
import { isIdempotencyKey } from "@hype/contracts/idempotency";

import { ApiError } from "@/lib/api-client";
import {
	balanceErrorText,
	balanceRequest,
	isOtherChange,
	newBalanceKey,
} from "./balance-request";

describe("newBalanceKey (#1060)", () => {
	test("is a UUID the server's idempotent() accepts, fresh each time", () => {
		const a = newBalanceKey();
		const b = newBalanceKey();
		expect(isIdempotencyKey(a)).toBe(true);
		expect(isIdempotencyKey(b)).toBe(true);
		expect(a).not.toBe(b);
	});

	test("a dashless UUID (the old hand-made key) is rejected", () => {
		expect(isIdempotencyKey(newBalanceKey().replaceAll("-", ""))).toBe(false);
	});
});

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

describe("a form sent again after a lost answer", () => {
	test("a corrected amount says that the first change may be saved", () => {
		const refused = new ApiError(
			409,
			"IDEMPOTENCY_KEY_REUSED",
			"This Idempotency-Key was already used for another request"
		);
		expect(isOtherChange(refused)).toBe(true);
		expect(balanceErrorText(refused)).toContain("check the balance");
		expect(balanceErrorText(refused)).not.toContain("Idempotency");
	});

	test("every other refusal keeps the server's words", () => {
		const poor = new ApiError(409, "NEGATIVE", "The balance is too low");
		expect(isOtherChange(poor)).toBe(false);
		expect(balanceErrorText(poor)).toBe("The balance is too low");
	});
});
