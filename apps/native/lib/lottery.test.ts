/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { shownNumbers } from "./lottery";

const numbers = (count: number) =>
	Array.from({ length: count }, (_, index) => index + 1);

describe("shownNumbers", () => {
	test("a few tickets are all there, without a note", () => {
		expect(shownNumbers([])).toEqual({ more: null, shown: [] });
		expect(shownNumbers(numbers(200))).toEqual({
			more: null,
			shown: numbers(200),
		});
	});

	test("says how many tickets are left out", () => {
		const { more, shown } = shownNumbers(numbers(1450));
		expect(shown).toHaveLength(200);
		expect(more).toBe("and 1,250 more");
	});
});
