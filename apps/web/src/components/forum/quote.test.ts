import { describe, expect, test } from "bun:test";
import {
	markdownToValue,
	valueToMarkdown,
} from "@/components/core/rich-editor/markdown";
import {
	addQuote,
	answeredAfter,
	QUOTE_MAX,
	quotedLines,
	quoteMarkdown,
} from "./quote";

const STEAM_ID = "76561190000000001";

describe("quotedLines (#1233)", () => {
	test("one line per line of the reply", () => {
		expect(
			quotedLines("<p>one<br>two</p>\n<ul>\n<li>three</li>\n</ul>")
		).toEqual(["one", "two", "three"]);
	});

	test("leaves out what the reply itself quoted, however deep", () => {
		expect(
			quotedLines(
				"<blockquote><p>a</p><blockquote><p>b</p></blockquote><p>c</p></blockquote><p>mine</p>"
			)
		).toEqual(["mine"]);
	});

	test("a spoiler stays hidden", () => {
		expect(
			quotedLines('<p>He <span class="fm-spoiler">dies</span> there</p>')
		).toEqual(["He (spoiler) there"]);
	});

	test("emotes and mentions stay what they are", () => {
		expect(
			quotedLines(
				`<p><a href="/profiles/${STEAM_ID}" class="mention">@Ana Lee</a> hi <img class="fm-emote" src="https://x.test/a.png" alt=":big_smile:" /></p>`
			)
		).toEqual([`@[Ana Lee](/u/${STEAM_ID}) hi :big_smile:`]);
	});

	test("a reply with only a picture or a video says so", () => {
		expect(quotedLines('<p><img src="https://x.test/a.png" /></p>')).toEqual([
			"(picture)",
		]);
		expect(
			quotedLines('<p><iframe src="https://x.test"></iframe></p>')
		).toEqual(["(video)"]);
	});

	test("words that look like markup stay words, addresses stay whole", () => {
		expect(
			quotedLines(
				"<p>2*3 &lt; [7]<br># no title<br>1. no list<br>https://x.test/a_b</p>"
			)
		).toEqual([
			"2\\*3 \\< \\[7\\]",
			"\\# no title",
			"1\\. no list",
			"https://x.test/a_b",
		]);
	});

	test("a long reply is cut at a word", () => {
		const [line = ""] = quotedLines(`<p>${"word ".repeat(500)}</p>`);
		expect(line.length).toBeLessThanOrEqual(QUOTE_MAX + 1);
		expect(line.endsWith("word…")).toBe(true);
	});
});

describe("quoteMarkdown", () => {
	const quote = quoteMarkdown({
		html: "<p>hello</p>",
		id: "r1",
		name: "Ana [x]",
		threadId: "t1",
	});

	test("names the author and links to the reply", () => {
		expect(quote).toBe(
			"> [Ana \\[x\\]](/forum/thread/t1/reply/r1#comment-r1) wrote:\n> hello"
		);
	});

	test("goes after the draft, with a line to write on", () => {
		expect(addQuote("", quote)).toBe(`${quote}\n\n\u200B`);
		expect(addQuote("Agreed.\n", quote)).toBe(`Agreed.\n\n${quote}\n\n\u200B`);
	});

	test("the reply box opens it with an empty last line", () => {
		const plain = quoteMarkdown({
			html: "<p>hello</p>",
			id: "r1",
			name: "Ana",
			threadId: "t1",
		});
		const value = markdownToValue(addQuote("", plain));
		expect(value.map((block) => block.type)).toEqual(["blockquote", "p"]);
		expect(valueToMarkdown(value)).toBe(plain);
	});
});

describe("answeredAfter (#6382)", () => {
	test("a quote does not change who a draft answers", () => {
		expect(
			answeredAfter({ drafted: "first", picked: "other", quoted: "> hi" })
		).toBe("first");
	});

	test("a quote in a box that answers nobody answers the quoted reply", () => {
		expect(
			answeredAfter({ drafted: null, picked: "other", quoted: "> hi" })
		).toBe("other");
	});

	test("the Reply and Cancel buttons do change it", () => {
		expect(
			answeredAfter({ drafted: "first", picked: "other", quoted: null })
		).toBe("other");
		expect(
			answeredAfter({ drafted: "first", picked: null, quoted: null })
		).toBeNull();
	});
});
