// The old site's tags rewritten into the dialect the renderers draw
// (fixtures: legacy-markup.fixtures.ts, cleaned the way the renderers clean
// them first).
import { describe, expect, test } from "bun:test";
import { cleanLegacyText, fixLegacyText } from "@hype/db/lib/legacy-content";
import { normalizeLegacyMarkup } from "./legacy-markup";
import { LEGACY_FEED, LEGACY_FORUM } from "./legacy-markup.fixtures";

const feed = (key: keyof typeof LEGACY_FEED) =>
	normalizeLegacyMarkup(
		cleanLegacyText(fixLegacyText(LEGACY_FEED[key])),
		"rich"
	);
const forum = (key: keyof typeof LEGACY_FORUM) =>
	normalizeLegacyMarkup(cleanLegacyText(LEGACY_FORUM[key]), "forum");

describe("quotes", () => {
	test("[quote=Name] becomes a Markdown quote with the name, reply outside", () => {
		expect(feed("quoteNamed")).toBe(
			"\n\n> **Hazard**\n> anyone up for mge?\n\n\nsure, give me 10 mins"
		);
		expect(forum("quote")).toBe(
			"\n\n> **Bob**\n> who has the event key?\n\n\nme, pm me"
		);
	});

	test("a quote inside a quote nests", () => {
		expect(feed("quoteNested")).toBe(
			"\n\n> **Mia**\n> > first!\n>\n> no, second\n\nthird, obviously"
		);
	});

	test("a `> ` line quotes only itself", () => {
		expect(feed("quoteLine")).toBe(
			"> Servers restart tonight at 8\n\nok thanks for the heads up"
		);
	});

	test("quoted names are escaped and stray quote tags dropped", () => {
		expect(normalizeLegacyMarkup('[quote="*Bob*"]hi[/quote]', "rich")).toBe(
			"\n\n> **\\*Bob\\***\n> hi\n\n"
		);
		expect(normalizeLegacyMarkup("hello[/quote] there [quote]", "rich")).toBe(
			"hello there "
		);
	});
});

describe("spoilers", () => {
	test("[spoiler=Title] shows the title before the spoiler", () => {
		expect(feed("spoilerTitled")).toBe(
			"Finished the campaign **Ending** [spoiler]the medic was the spy all along[/spoiler]"
		);
	});

	test("an unclosed spoiler in any case closes at the end", () => {
		expect(feed("spoilerUnclosed")).toBe(
			"Answer to the riddle: [spoiler]a payload cart[/spoiler]"
		);
	});

	test("over paragraphs: one block (feed), one per paragraph (forum)", () => {
		expect(feed("spoilerParagraphs")).toBe(
			"Patch notes leaked \n[spoiler]new map: cp_titan\n\nnew hat: the Crown[/spoiler]\n enjoy"
		);
		expect(forum("spoilerParagraphs")).toBe(
			"[spoiler]part one[/spoiler]\n\n[spoiler]part two[/spoiler]"
		);
	});

	test("nested spoilers merge, empty ones and orphan closes go", () => {
		expect(
			normalizeLegacyMarkup(
				"[spoiler]a [spoiler]b[/spoiler] c[/spoiler]",
				"rich"
			)
		).toBe("[spoiler]a b c[/spoiler]");
		expect(
			normalizeLegacyMarkup("x [spoiler] [/spoiler][/spoiler] y", "rich")
		).toBe("x   y");
	});
});

describe("colours", () => {
	test("[color=red] is the editor's [color: red]", () => {
		expect(feed("colorEquals")).toBe(
			"[color: red]WARNING[/color] do not trade with this guy"
		);
		expect(forum("colour")).toBe("[color: orange]Event tonight[/color]");
	});

	test("a colour the old site never had keeps its text, uncoloured", () => {
		expect(feed("colorUnknown")).toBe("Happy birthday Mia!");
	});

	test("a colour inside another closes it and reopens it after", () => {
		expect(feed("colorNested")).toBe(
			"[color: red]red [/color][color: blue]blue[/color][color: red] red again[/color]"
		);
	});

	test("a colour over paragraphs is paired in each, extra closes dropped", () => {
		expect(feed("colorParagraphs")).toBe(
			"[color: green]Event starts Friday[/color]\n\n[color: green]Prizes: 3 keys[/color]"
		);
	});
});

describe("what stays", () => {
	test("code keeps its tags exactly", () => {
		expect(feed("codeSpan")).toBe(LEGACY_FEED.codeSpan);
		const fenced = "```\n[quote]x[/quote]\n[color=red]y\n```\n[color=red]z";
		expect(normalizeLegacyMarkup(fenced, "rich")).toBe(
			"```\n[quote]x[/quote]\n[color=red]y\n```\n[color: red]z[/color]"
		);
	});

	test("plain text, mentions and emotes are untouched", () => {
		for (const key of ["mentionSpaces", "mentionLegacyId", "emotes"] as const) {
			expect(feed(key)).toBe(fixLegacyText(LEGACY_FEED[key]));
		}
	});

	test("[video=youtube] becomes [video]", () => {
		expect(
			normalizeLegacyMarkup("[video=youtube]https://youtu.be/x[/video]", "rich")
		).toBe("[video]https://youtu.be/x[/video]");
	});
});
