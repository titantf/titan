/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { CodeCheck, ProtectionChoices } from "./protection";
import {
	DEFAULT_PROTECTION,
	FRESH_FOR_MS,
	lowersProtection,
	needsCode,
	PROTECTION_ROWS,
	protectedCount,
	SALE_AMOUNTS,
} from "./protection";

const NOW = Date.UTC(2026, 10, 30, 12);
const ALL_OFF: ProtectionChoices = {
	marketSaleFromCents: 2000,
	marketSales: false,
	tradeLink: false,
	trades: false,
	withdrawals: false,
};
const ask = (
	check: CodeCheck,
	extra: Partial<Parameters<typeof needsCode>[0]> = {}
) =>
	needsCode({
		check,
		choices: DEFAULT_PROTECTION,
		enabled: true,
		now: NOW,
		...extra,
	});

describe("defaults", () => {
	test("everything that moves value away is on", () => {
		expect(DEFAULT_PROTECTION.withdrawals).toBe(true);
		expect(DEFAULT_PROTECTION.tradeLink).toBe(true);
		expect(DEFAULT_PROTECTION.trades).toBe(true);
		expect(DEFAULT_PROTECTION.marketSales).toBe(true);
		expect(protectedCount(DEFAULT_PROTECTION)).toBe(PROTECTION_ROWS.length);
	});

	test("the default sale amount is one of the choices", () => {
		const amounts: readonly number[] = SALE_AMOUNTS;
		expect(amounts).toContain(DEFAULT_PROTECTION.marketSaleFromCents);
	});
});

describe("needsCode", () => {
	test("nothing asks while two-step verification is off", () => {
		for (const check of ["sign-in", "withdrawal", "turn-off"] as const) {
			expect(ask(check, { enabled: false })).toEqual({
				reason: "off",
				required: false,
			});
		}
	});

	test("sign-in on a new device always asks", () => {
		expect(ask("sign-in", { choices: ALL_OFF })).toEqual({
			reason: "always",
			required: true,
		});
	});

	test("sign-in on a remembered device does not ask", () => {
		expect(ask("sign-in", { deviceRemembered: true })).toEqual({
			reason: "remembered-device",
			required: false,
		});
	});

	test("a code a minute ago does not let a new sign-in through", () => {
		expect(ask("sign-in", { lastVerifiedAt: NOW - 60_000 }).required).toBe(
			true
		);
	});

	test("security changes always ask, even right after a code", () => {
		for (const check of [
			"turn-off",
			"new-backup-codes",
			"lower-protection",
		] as const) {
			expect(
				ask(check, { choices: ALL_OFF, lastVerifiedAt: NOW - 1000 })
			).toEqual({ reason: "always", required: true });
		}
	});

	test("a remembered device still asks for the protected actions", () => {
		expect(ask("withdrawal", { deviceRemembered: true }).required).toBe(true);
	});

	test("the player's switches decide the optional checks", () => {
		for (const row of PROTECTION_ROWS) {
			expect(ask(row.check, { amountCents: 99_999 }).required).toBe(true);
			expect(ask(row.check, { amountCents: 99_999, choices: ALL_OFF })).toEqual(
				{ reason: "choice-off", required: false }
			);
		}
	});

	test("market sales ask from the amount up", () => {
		expect(ask("market-sale", { amountCents: 1999 })).toEqual({
			reason: "under-amount",
			required: false,
		});
		expect(ask("market-sale", { amountCents: 2000 }).required).toBe(true);
		expect(ask("market-sale", { amountCents: 2001 }).required).toBe(true);
	});

	test("amount 0 asks for every sale", () => {
		const choices = { ...DEFAULT_PROTECTION, marketSaleFromCents: 0 };
		expect(ask("market-sale", { amountCents: 1, choices }).required).toBe(true);
	});

	test("a sale of unknown worth asks", () => {
		expect(ask("market-sale").required).toBe(true);
		expect(ask("market-sale", { amountCents: null }).required).toBe(true);
	});

	test("the amount only matters for market sales", () => {
		expect(ask("trade", { amountCents: 1 }).required).toBe(true);
	});

	test("a code stays good for ten minutes on the optional checks", () => {
		expect(ask("trade", { lastVerifiedAt: NOW - 60_000 })).toEqual({
			reason: "just-verified",
			required: false,
		});
		expect(
			ask("trade", { lastVerifiedAt: NOW - FRESH_FOR_MS + 1 }).required
		).toBe(false);
		expect(ask("trade", { lastVerifiedAt: NOW - FRESH_FOR_MS }).required).toBe(
			true
		);
	});

	test("a time in the future is not trusted", () => {
		expect(ask("trade", { lastVerifiedAt: NOW + 60_000 }).required).toBe(true);
	});
});

describe("lowersProtection", () => {
	test("switching a check off lowers it", () => {
		for (const row of PROTECTION_ROWS) {
			expect(
				lowersProtection(DEFAULT_PROTECTION, {
					...DEFAULT_PROTECTION,
					[row.key]: false,
				})
			).toBe(true);
		}
	});

	test("switching a check on does not", () => {
		expect(lowersProtection(ALL_OFF, DEFAULT_PROTECTION)).toBe(false);
		expect(lowersProtection(DEFAULT_PROTECTION, DEFAULT_PROTECTION)).toBe(
			false
		);
	});

	test("a higher sale amount lowers it, a smaller one does not", () => {
		const at = (marketSaleFromCents: number) => ({
			...DEFAULT_PROTECTION,
			marketSaleFromCents,
		});
		expect(lowersProtection(at(2000), at(5000))).toBe(true);
		expect(lowersProtection(at(2000), at(500))).toBe(false);
		expect(lowersProtection(at(2000), at(0))).toBe(false);
	});

	test("the amount does not matter while market sales are off", () => {
		expect(
			lowersProtection(ALL_OFF, { ...ALL_OFF, marketSaleFromCents: 10_000 })
		).toBe(false);
	});
});
