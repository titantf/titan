import { describe, expect, test } from "bun:test";

import { withoutQuotes } from "./quoted";

describe("withoutQuotes (#1233)", () => {
	test("drops quote blocks and keeps the rest", () => {
		expect(
			withoutQuotes("> [ann](/forum/x) wrote:\n>\n> hi @bob\n\nhello @ann")
		).toBe("\nhello @ann");
	});

	test("a > inside a line is not a quote", () => {
		expect(withoutQuotes("3 > 2 @bob")).toBe("3 > 2 @bob");
	});

	test("a message that is only a quote has nothing left", () => {
		expect(withoutQuotes("> @bob").trim()).toBe("");
	});
});
