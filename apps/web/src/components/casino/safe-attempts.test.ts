/// <reference types="bun" />
// "Past codes" skipped codes when more were tried than one read brings, and
// ended without saying that there were more (#5590).
import { describe, expect, test } from "bun:test";

import { ATTEMPTS_READ, isCut, mergeAttempts } from "./safe-attempts";
import type { SafeAttempt } from "./types";

/** `count` codes, newest first, the newest with the number `newest`. */
const codes = (newest: number, count: number): SafeAttempt[] =>
	Array.from({ length: count }, (_, n) => ({
		code: newest - n,
		createdAt: "2026-01-01T00:00:00.000Z",
		id: String(newest - n),
		user: null,
	})) as unknown as SafeAttempt[];

const numbers = (attempts: SafeAttempt[]) => attempts.map(({ code }) => code);

describe("mergeAttempts", () => {
	test("puts new codes first, each code once", () => {
		expect(numbers(mergeAttempts(codes(5, 3), codes(7, 4)))).toEqual([
			7, 6, 5, 4, 3,
		]);
	});

	test("keeps the latest 50", () => {
		const kept = mergeAttempts(codes(50, 45), codes(60, 10));
		expect(kept).toHaveLength(50);
		expect(kept[0]?.code).toBe(60);
	});

	test("leaves no gap when more codes came than one read brings", () => {
		const kept = numbers(
			mergeAttempts(codes(40, 30), codes(200, ATTEMPTS_READ))
		);
		expect(kept[0]).toBe(200);
		expect(kept.at(-1)).toBe(200 - ATTEMPTS_READ + 1);
		expect(kept).toHaveLength(ATTEMPTS_READ);
	});
});

test("only a list that reached its limit is called cut", () => {
	expect(isCut(30, 2576)).toBe(true);
	expect(isCut(30, 30)).toBe(false);
	// The count can be read a moment before the codes.
	expect(isCut(3, 4)).toBe(false);
});
