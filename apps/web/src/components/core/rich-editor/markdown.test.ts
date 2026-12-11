import { describe, expect, test } from "bun:test";

import { markdownToValue, valueToMarkdown } from "./markdown";

const roundTrip = (markdown: string) =>
	valueToMarkdown(markdownToValue(markdown));

describe("rich editor Markdown", () => {
	test("posts come back as they were written", () => {
		for (const markdown of [
			"",
			"gg everyone",
			"line one\nline two",
			"para one\n\npara two",
			"**bold** _italic_ ~~gone~~ `code`",
			"[titan](https://titan.tf)",
			"![a pic](https://example.com/a.png)",
			"# Patch notes\n\n## Fixes",
			"> quoted\n\nreply",
			"- one\n- two",
			"- one\n  - nested\n- two",
			"1. first\n2. second",
			"- [ ] todo\n- [x] done",
			"| a | b |\n| - | - |\n| 1 | 2 |",
			"---",
			"```\nconst a = 1;\n```",
			"see https://titan.tf now",
		]) {
			expect(roundTrip(markdown)).toBe(markdown);
		}
	});

	test("the forum's own markup is kept as it is", () => {
		for (const markdown of [
			"[color: red]hot[/color] and [center]middle[/center]",
			"[spoiler]twist[/spoiler]",
			"[video]https://youtu.be/abc[/video]",
			"!thread abc123 and !item 42",
			"nice :kappa_hd: thanks @myst",
			"hey @[Some Name]",
		]) {
			expect(roundTrip(markdown)).toBe(markdown);
		}
	});

	test("everyday text is not rewritten", () => {
		for (const markdown of [
			// Hearts and comparisons are text here, never HTML.
			"i <3 this",
			"<3 and a > b",
			"x < y and y > z",
			"gg <br> wp",
			// Names and addresses that end in an underscore.
			"@name_ and :emote_: ok",
			"http://a.b/c_d_e_ done",
			// Square brackets that are not links.
			"[Titan] server is up",
			"www.titan.tf and me@titan.tf",
			"$5 and 50% and |pipe| and {brace}",
			// Sums, ranks and "about": no backslashes, no spelled-out letters.
			"5 * 3 * 2",
			"2*3*4",
			"#1 server",
			"~10 players",
			"snake_case_name and cp_dustbowl_final",
			"^_^ and >_<",
		]) {
			expect(roundTrip(markdown)).toBe(markdown);
		}
	});

	test("a star or hash that would start a list or a heading stays escaped", () => {
		expect(roundTrip("\\* not a bullet")).toBe("\\* not a bullet");
		expect(roundTrip("\\# not a heading")).toBe("\\# not a heading");
		expect(roundTrip("- a * b")).toBe("- a * b");
		expect(roundTrip("~5 or ~6")).toBe("\\~5 or \\~6");
	});

	test("a space beside a line break never becomes an entity", () => {
		expect(roundTrip("hello \nworld")).toBe("hello\nworld");
		expect(roundTrip("**bold** \nnext")).toBe("**bold**\nnext");
		expect(roundTrip("pic ![](https://example.com/z.png)")).not.toContain(
			"&#x20;"
		);
	});

	test("code keeps its angle brackets and escapes", () => {
		for (const markdown of [
			"`a < b` and `x_`",
			"```\nif (a < b) {\n  return [x];\n}\n```",
		]) {
			expect(roundTrip(markdown)).toBe(markdown);
		}
	});

	test("empty lines in the editor do not pile up as blank lines", () => {
		const empty = () => ({ children: [{ text: "" }], type: "p" });
		const line = (text: string) => ({ children: [{ text }], type: "p" });
		expect(
			valueToMarkdown([line("one"), empty(), empty(), line("two"), empty()])
		).toBe("one\n\ntwo");
		// Blank lines inside a code block are part of the code.
		expect(roundTrip("```\na\n\n\nb\n```")).toBe("```\na\n\n\nb\n```");
	});

	test("empty text is one empty paragraph", () => {
		expect(markdownToValue("   ")).toEqual([
			{ children: [{ text: "" }], type: "p" },
		]);
	});
});
