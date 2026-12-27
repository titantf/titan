/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { askedFor } from "./search-question";

describe("askedFor (#2320)", () => {
	const ASKED: readonly [typed: string, about: string][] = [
		["how do i get gems", "gems"],
		["how do i level up", "level"],
		["why was I banned?", "banned"],
		["where's the market", "market"],
		["launcher not working", "launcher"],
		["my launcher doesn't work", "launcher"],
	];
	for (const [typed, about] of ASKED) {
		test(`"${typed}" is about ${about}`, () => {
			expect(askedFor(typed)).toBe(about);
		});
	}

	test("other words stay as they were typed", () => {
		for (const typed of ["Return of the Legends", "my stats", "!shop", "can"]) {
			expect(askedFor(typed)).toBe(typed);
		}
	});
});
