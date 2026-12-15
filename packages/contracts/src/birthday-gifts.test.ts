import { describe, expect, test } from "bun:test";

import {
	BIRTHDAY_WRAP_LABELS,
	BIRTHDAY_WRAPS,
	DEFAULT_BIRTHDAY_WRAP,
	knownWrap,
} from "./birthday-gifts";

describe("birthday gift wrapping papers", () => {
	test("the Designer's four papers, in picker order, with their labels", () => {
		expect([...BIRTHDAY_WRAPS]).toEqual([
			"party",
			"kraft",
			"confetti",
			"stripes",
		]);
		expect(BIRTHDAY_WRAP_LABELS).toEqual({
			confetti: "Confetti",
			kraft: "Brown paper",
			party: "Party night",
			stripes: "Candy stripe",
		});
		expect(DEFAULT_BIRTHDAY_WRAP).toBe("party");
	});

	test("an id that is not a paper reads as the default paper", () => {
		for (const wrap of BIRTHDAY_WRAPS) {
			expect(knownWrap(wrap)).toBe(wrap);
		}
		// Former papers, an id from a newer build, nothing at all.
		for (const wrap of ["candy", "frost", "tartan", "glitter", "", null]) {
			expect(knownWrap(wrap)).toBe(DEFAULT_BIRTHDAY_WRAP);
		}
		expect(knownWrap(undefined)).toBe(DEFAULT_BIRTHDAY_WRAP);
	});
});
