/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	formatTenure,
	milestoneLabel,
	PLUS_TIERS,
	plusLoyalty,
	plusTierFor,
} from "./plus-loyalty-model";

describe("plus loyalty tiers", () => {
	test("tiers climb in order and indexes match", () => {
		PLUS_TIERS.forEach((t, i) => {
			expect(t.index).toBe(i + 1);
			if (i > 0) {
				expect(t.months).toBeGreaterThan(PLUS_TIERS[i - 1]?.months ?? 0);
			}
		});
	});

	test("no tier before the first full month", () => {
		expect(plusTierFor(0)).toBeNull();
		expect(plusTierFor(0.9)).toBeNull();
		expect(plusTierFor(-3)).toBeNull();
		expect(plusTierFor(Number.NaN)).toBeNull();
	});

	test("each milestone lands exactly on its month", () => {
		expect(plusTierFor(1)?.id).toBe("steel");
		expect(plusTierFor(2)?.id).toBe("steel");
		expect(plusTierFor(3)?.id).toBe("bronze");
		expect(plusTierFor(11)?.id).toBe("silver");
		expect(plusTierFor(12)?.id).toBe("gold");
		expect(plusTierFor(59)?.id).toBe("obsidian");
		expect(plusTierFor(60)?.id).toBe("titan");
		expect(plusTierFor(400)?.id).toBe("titan");
	});

	test("progress to the next tier", () => {
		const p = plusLoyalty(14);
		expect(p.tier?.id).toBe("gold");
		expect(p.next?.id).toBe("platinum");
		expect(p.monthsToNext).toBe(10);
		expect(p.stepProgress).toBeCloseTo(2 / 12);

		const fresh = plusLoyalty(0);
		expect(fresh.tier).toBeNull();
		expect(fresh.next?.id).toBe("steel");
		expect(fresh.monthsToNext).toBe(1);
		expect(fresh.stepProgress).toBe(0);

		const top = plusLoyalty(72);
		expect(top.next).toBeNull();
		expect(top.monthsToNext).toBe(0);
		expect(top.stepProgress).toBe(1);
	});

	test("tenure and tick labels read naturally", () => {
		expect(formatTenure(0)).toBe("0 months");
		expect(formatTenure(1)).toBe("1 month");
		expect(formatTenure(12)).toBe("1 year");
		expect(formatTenure(27)).toBe("2 years 3 months");
		expect(milestoneLabel(6)).toBe("6 mo");
		expect(milestoneLabel(24)).toBe("2 yr");
	});
});
