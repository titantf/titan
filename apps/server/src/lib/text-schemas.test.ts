import { describe, expect, test } from "bun:test";

import { text } from "./text-schemas";

describe("required text", () => {
	test("a text over the limit is refused, not cut", () => {
		for (const length of [11, 20, 21]) {
			const result = text(10).safeParse("a".repeat(length));
			expect(result.success).toBe(false);
			expect(result.error?.issues[0]?.message).toBe(
				"Use at most 10 characters."
			);
		}
	});

	test("a text at the limit is kept whole, spaces around it do not count", () => {
		expect(text(10).parse(`  ${"a".repeat(10)}\r\n`)).toBe("a".repeat(10));
		expect(text(10).safeParse("   ").success).toBe(false);
	});
});
