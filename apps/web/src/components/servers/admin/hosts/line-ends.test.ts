import { describe, expect, test } from "bun:test";

import { boxText, withLineEnds } from "./line-ends";

/** What a save sends after `edit` was made in the text box. */
const saved = (raw: string, edit: (text: string) => string) =>
	withLineEnds(edit(boxText(raw)), raw);

describe("line ends of a file saved from the editor", () => {
	const mixed = "one\r\ntwo\nthree\nfour\r\nfive";

	test("a file nobody changed comes back as it was", () => {
		for (const raw of [mixed, "", "a", "a\r\n", "a\rb\n\r\nc\r"]) {
			expect(saved(raw, (text) => text)).toBe(raw);
		}
	});

	test("one edited line changes only that line", () => {
		expect(saved(mixed, (text) => text.replace("three", "3"))).toBe(
			"one\r\ntwo\n3\nfour\r\nfive"
		);
	});

	test("lines around an added or removed line keep their ends", () => {
		expect(saved(mixed, (text) => text.replace("two\n", "two\nnew\n"))).toBe(
			"one\r\ntwo\nnew\nthree\nfour\r\nfive"
		);
		expect(saved(mixed, (text) => text.replace("two\n", ""))).toBe(
			"one\r\nthree\nfour\r\nfive"
		);
	});

	test("new lines get the end most of the file has", () => {
		expect(saved("a\r\nb\r\nc", (text) => `${text}\nd\ne`)).toBe(
			"a\r\nb\r\nc\r\nd\r\ne"
		);
		expect(saved("a\nb\nc", (text) => `${text}\nd`)).toBe("a\nb\nc\nd");
		expect(saved("", () => "a\nb")).toBe("a\nb");
	});

	test("the same line many times over is not mixed up", () => {
		expect(saved("x\r\nx\nx\r\n", (text) => `${text}x\n`)).toBe(
			"x\r\nx\nx\r\nx\r\n"
		);
	});
});
