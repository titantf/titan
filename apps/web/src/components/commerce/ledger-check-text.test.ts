/// <reference types="bun" />
import { expect, test } from "bun:test";

import { mismatchText } from "./ledger-check-text";

test("a real difference shows both numbers in full", () => {
	expect(
		mismatchText({
			balance: 16_312,
			currency: "xp",
			last: 16_300,
			ledger: 16_300,
		})
	).toBe("16,312 vs 16,300 in the ledger, off by +12");
	expect(
		mismatchText({
			balance: 1_200_050,
			currency: "credits",
			last: 1_200_170,
			ledger: 1_200_170,
		})
	).toBe("$12,000.50 vs $12,001.70 in the ledger, off by −$1.20");
});

test("a wrong newest row is said in words, not as a difference of 0", () => {
	expect(
		mismatchText({
			balance: 16_312,
			currency: "xp",
			last: 16_300,
			ledger: 16_312,
		})
	).toBe(
		"The rows add up to 16,312, but the newest row says the balance is 16,300"
	);
});
