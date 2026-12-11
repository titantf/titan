import { describe, expect, test } from "bun:test";

import {
	POSTING_RULES,
	RULES_AGREEMENT_DAYS,
	rulesAgreementDue,
	rulesAgreementKey,
} from "./posting-rules-key";

const DAY = 86_400_000;
const now = Date.UTC(2026, 11, 3, 12);

describe("rulesAgreementDue", () => {
	test("asks a player who never agreed", () => {
		expect(rulesAgreementDue(null, now)).toBe(true);
		expect(rulesAgreementDue("", now)).toBe(true);
	});

	test("stays quiet for a week after agreeing", () => {
		expect(rulesAgreementDue(String(now), now)).toBe(false);
		expect(rulesAgreementDue(String(now - DAY), now)).toBe(false);
		expect(rulesAgreementDue(String(now - 7 * DAY + 1), now)).toBe(false);
	});

	test("asks again once the week is over", () => {
		expect(rulesAgreementDue(String(now - 7 * DAY), now)).toBe(true);
		expect(rulesAgreementDue(String(now - 30 * DAY), now)).toBe(true);
	});

	test("asks again for a damaged value", () => {
		for (const stored of ["1", "yes", "NaN", "-5", "1.5e12", " 12 "]) {
			expect(rulesAgreementDue(stored, now)).toBe(true);
		}
	});

	test("a clock set a little ahead does not ask again, far ahead does", () => {
		expect(rulesAgreementDue(String(now + 60_000), now)).toBe(false);
		expect(rulesAgreementDue(String(now + 8 * DAY), now)).toBe(true);
	});

	test("the gap is one week", () => {
		expect(RULES_AGREEMENT_DAYS).toBe(7);
	});
});

describe("rulesAgreementKey", () => {
	test("is one key per player", () => {
		expect(rulesAgreementKey("a")).not.toBe(rulesAgreementKey("b"));
		expect(rulesAgreementKey("a")).toBe(rulesAgreementKey("a"));
	});
});

describe("POSTING_RULES", () => {
	test("has four rules with unique ids and no em dashes", () => {
		expect(POSTING_RULES).toHaveLength(4);
		expect(new Set(POSTING_RULES.map((r) => r.id)).size).toBe(4);
		for (const rule of POSTING_RULES) {
			expect(`${rule.title}${rule.detail}`).not.toContain("—");
		}
	});
});
