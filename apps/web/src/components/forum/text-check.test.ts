/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { textProblem } from "./text-check";

describe("the text of a thread or a reply", () => {
	test("may not be empty", () => {
		expect(textProblem(" \n", 10, "Write a reply first.")).toBe(
			"Write a reply first."
		);
		expect(textProblem("hello", 10, "Write a reply first.")).toBeNull();
	});

	test("may be as long as the limit and no longer", () => {
		expect(textProblem("a".repeat(10_000), 10_000, "")).toBeNull();
		expect(textProblem("a".repeat(10_001), 10_000, "")).toBe(
			"This is too long. Use at most 10,000 characters."
		);
	});
});
