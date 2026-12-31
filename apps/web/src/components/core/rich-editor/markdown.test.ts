import { describe, expect, test } from "bun:test";
import type { TText, Value } from "platejs";

import {
	markdownToValue,
	valueToMarkdown,
} from "@/components/core/rich-editor/markdown";
import {
	hasMention,
	mentionNode,
	plainWithTokens,
} from "@/components/core/rich-editor/mention-node";
import { pageNode } from "@/components/core/rich-editor/page-node";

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

	test("an address between forum tags does not take the closing tag along", () => {
		for (const markdown of [
			"[video]https://www.youtube.com/watch?v=a_B-c&t=3[/video]",
			"[center]Middle[/center]\n[video]https://youtu.be/abc[/video] gg",
			"[spoiler]https://titan.tf[/spoiler]",
		]) {
			const value = markdownToValue(markdown);
			expect(JSON.stringify(value)).not.toContain('"type":"a"');
			expect(valueToMarkdown(value)).toBe(markdown);
		}
		expect(JSON.stringify(markdownToValue("see https://titan.tf"))).toContain(
			'"type":"a"'
		);
	});

	test("a picked player is saved as their account link (#770)", () => {
		const token = "@[Ana Lee](/u/76561190000000001)";
		expect(roundTrip(`hi ${token} gg`)).toBe(`hi ${token} gg`);
		const picked: Value = [
			{
				children: [
					{ text: "hi @" },
					{
						children: [{ text: "Ana Lee" }],
						type: "a",
						url: "/u/76561190000000001",
					},
					{ text: " gg" },
				],
				type: "p",
			},
		];
		expect(valueToMarkdown(picked)).toBe(`hi ${token} gg`);
	});

	test("a stored mention opens as one piece and saves the same (#1224)", () => {
		const token = "@[Ana Lee](/u/76561190000000001)";
		const value = markdownToValue(`hi ${token} gg`);
		const line = value[0]?.children ?? [];
		expect(line).toContainEqual(mentionNode("76561190000000001", "Ana Lee"));
		expect(line.some((node) => node.type === "a")).toBe(false);
		expect(valueToMarkdown(value)).toBe(`hi ${token} gg`);
		const piece: Value = [
			{
				children: [
					{ text: "gg " },
					mentionNode("76561190000000001", "Ana Lee"),
					{ text: "" },
				],
				type: "p",
			},
		];
		expect(valueToMarkdown(piece)).toBe(`gg ${token}`);
		// A plain profile link, an email and old `@name` handles stay as written.
		for (const markdown of [
			"[Ana](/u/76561190000000001)",
			"me@[Ana](/u/76561190000000001)",
			"hey @myst",
		]) {
			expect(roundTrip(markdown)).toBe(markdown);
		}
	});

	test("copied mentions keep their token (#1224)", () => {
		const value = markdownToValue("hi @[Ana Lee](/u/76561190000000001)\n\nbye");
		expect(hasMention(value)).toBe(true);
		expect(plainWithTokens(value)).toBe(
			"hi @[Ana Lee](/u/76561190000000001)\nbye\n"
		);
		expect(hasMention(markdownToValue("plain"))).toBe(false);
	});

	test("a picked page is one piece and saves as its token (#1757)", () => {
		const token = "#[Giveaway](/arcade/giveaways/12)";
		const value = markdownToValue(`join ${token} now`);
		const line = value[0]?.children ?? [];
		expect(line).toContainEqual(pageNode({ kind: "giveaway", ref: "12" }));
		expect(valueToMarkdown(value)).toBe(`join ${token} now`);
		expect(hasMention(value)).toBe(true);
		expect(plainWithTokens(value)).toBe(`join ${token} now\n`);
		for (const markdown of [
			token,
			`- ${token}`,
			"#[Market listing](/market/12) and #[Shop item](/shop?item=7)",
			// Named after the item: an item card (#1429), not a page.
			"#[Hat](/market/12)",
			// An address stays an address: posts draw its card.
			"see https://titan.tf/arcade/giveaways/12 now",
			"[a raffle](/arcade/giveaways/12)",
		]) {
			expect(roundTrip(markdown)).toBe(markdown);
		}
		const items = markdownToValue("#[Hat](/market/12)")[0]?.children ?? [];
		expect(items.some((node) => node.type === "item_mention")).toBe(true);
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

	const paragraph = (...children: TText[]) => ({ children, type: "p" });

	test("an address typed last is posted as an address", () => {
		for (const text of [
			"https://titan.tf",
			"see https://www.titan.tf/shop?b=1&t=3",
			"www.titan.tf",
			"me@titan.tf",
			"[video]https://youtu.be/abc?a=1&t=3[/video]",
		]) {
			expect(valueToMarkdown([paragraph({ text })])).toBe(text);
		}
	});

	test("a line break at the end of a paragraph is not written as HTML", () => {
		expect(valueToMarkdown([paragraph({ text: "hello\n" })])).toBe("hello");
		expect(valueToMarkdown([paragraph({ text: "\n" })])).toBe("");
		expect(
			valueToMarkdown([
				paragraph({ text: "one\ntwo\n\n" }),
				paragraph({ bold: true, text: "three" }, { text: "\n" }),
				paragraph({ text: "four" }),
			])
		).toBe("one\ntwo\n\n**three**\n\nfour");
		// A tag a player typed is their text.
		expect(valueToMarkdown([paragraph({ text: "use <br />" })])).toBe(
			"use <br />"
		);
	});

	test("spaces at the edge of bold and italic text move out of it", () => {
		const both = { bold: true, italic: true };
		expect(
			valueToMarkdown([paragraph({ ...both, text: "word " }, { text: "next" })])
		).toBe("_**word**_ next");
		expect(
			valueToMarkdown([
				paragraph({ text: "a" }, { ...both, text: " word" }, { text: " b" }),
			])
		).toBe("a _**word**_ b");
	});

	test("empty text is one empty paragraph", () => {
		expect(markdownToValue("   ")).toEqual([
			{ children: [{ text: "" }], type: "p" },
		]);
	});
});
