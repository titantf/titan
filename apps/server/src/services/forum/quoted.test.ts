import { describe, expect, test } from "bun:test";

import { quote } from "./notify";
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

describe("the text in a notification (#4218)", () => {
	const quoted = "> [ann](/forum/thread/1#comment-2) wrote:\n> hi there";

	test("is the reply, not the message it quotes", () => {
		expect(quote(`${quoted}\n\nhello ann`)).toBe("hello ann");
	});

	test("counts only the reply for its length", () => {
		expect(quote(`${quoted}\n\nabcdef`, 6)).toBe("abcdef");
		expect(quote(`${quoted}\n\nabcdefg`, 6)).toBe("abcde…");
	});

	test("is the quote when nothing else was written", () => {
		expect(quote(quoted)).toContain("hi there");
	});
});
