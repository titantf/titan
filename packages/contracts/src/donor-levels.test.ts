import { describe, expect, test } from "bun:test";

import {
	DONOR_LEVELS,
	donorLevelDetail,
	donorLevelFor,
	donorLevelLabel,
	donorStep,
	raiseDonorLevel,
} from "./donor-levels";

describe("donor levels (#676)", () => {
	test("a level staff set raises the counted one and never lowers it (#1431)", () => {
		const supporter = donorLevelFor(100);
		expect(raiseDonorLevel(supporter, 3)).toEqual({
			level: 3,
			name: "Patron",
			next: { cents: 20_000, name: "Benefactor" },
		});
		expect(raiseDonorLevel(supporter, 1)).toBe(supporter);
		expect(raiseDonorLevel(supporter, 0)).toBe(supporter);
		expect(raiseDonorLevel(null, 0)).toBeNull();
		expect(raiseDonorLevel(null, 5)?.name).toBe("Titan");
	});

	test("five levels, each starting above the last", () => {
		expect(DONOR_LEVELS.map((l) => l.level)).toEqual([1, 2, 3, 4, 5]);
		for (const [i, step] of DONOR_LEVELS.entries()) {
			expect(step.cents).toBeGreaterThan(DONOR_LEVELS[i - 1]?.cents ?? 0);
		}
	});

	test("nothing below US$1", () => {
		expect(donorLevelFor(0)).toBeNull();
		expect(donorLevelFor(99)).toBeNull();
		expect(donorLevelFor(-500)).toBeNull();
		expect(donorLevelFor(Number.NaN)).toBeNull();
		expect(donorLevelFor(null)).toBeNull();
		expect(donorLevelFor(undefined)).toBeNull();
	});

	test("the level a lifetime total reaches, with the next one", () => {
		expect(donorLevelFor(100)).toEqual({
			level: 1,
			name: "Supporter",
			next: { cents: 2500, name: "Backer" },
		});
		expect(donorLevelFor(2499)?.level).toBe(1);
		expect(donorLevelFor(2500)?.name).toBe("Backer");
		expect(donorLevelFor(7500)?.name).toBe("Patron");
		expect(donorLevelFor(19_999)?.name).toBe("Patron");
		expect(donorLevelFor(20_000)?.name).toBe("Benefactor");
		expect(donorLevelFor(50_000)).toEqual({
			level: 5,
			name: "Titan",
			next: null,
		});
		expect(donorLevelFor(1_000_000)?.level).toBe(5);
	});

	test("labels never show the total", () => {
		expect(donorStep(0)).toBe(1);
		expect(donorStep(9)).toBe(5);
		expect(donorLevelLabel(3)).toBe("Patron, donor level 3");
		const patron = donorLevelFor(9000);
		expect(patron && donorLevelDetail(patron)).toBe(
			"Patron, donor level 3: Benefactor from US$200 given in total"
		);
		const top = donorLevelFor(60_000);
		expect(top && donorLevelDetail(top)).toBe(
			"Titan, donor level 5, the top level"
		);
	});
});
