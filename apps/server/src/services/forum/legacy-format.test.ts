// Forum threads and comments imported from the old site render their old
// markup (fixtures: core/legacy-markup.fixtures.ts); new forum text keeps
// rendering exactly as before.
import { describe, expect, test } from "bun:test";
import {
	LEGACY_EMOTES,
	LEGACY_FORUM,
	LEGACY_MENTIONS,
} from "../core/legacy-markup.fixtures";
import { isLegacyComment } from "./comment-html";
import {
	forumExcerpt,
	type RenderContext,
	renderForumMarkdown,
} from "./format";

const CTX: RenderContext = {
	emotes: new Map(
		LEGACY_EMOTES.map((e) => [e.name, { ...e, id: e.name, mine: false }])
	),
	legacyMentions: LEGACY_MENTIONS,
};

const SPOILER_START_RE = /class="fm-spoiler"/g;
const HIDDEN_WORDS_RE = /medic|did|ran/;

const legacy = (key: keyof typeof LEGACY_FORUM) =>
	renderForumMarkdown(LEGACY_FORUM[key], CTX, { legacy: true }).trim();

describe("legacy forum text", () => {
	test('leftover \\n and \\" show as a line break and quotes', () => {
		expect(legacy("doubleEscaped")).toBe(
			'<p>First line<br />Second line with "quotes"</p>'
		);
	});

	test("[quote=Name] is a quote, the reply under it is not", () => {
		expect(legacy("quote")).toBe(
			"<blockquote>\n<p><strong>Bob</strong><br />who has the event key?</p>\n</blockquote>\n<p>me, pm me</p>"
		);
	});

	test("a spoiler over paragraphs hides each paragraph", () => {
		expect(legacy("spoilerParagraphs")).toBe(
			'<p><span class="fm-spoiler">part one</span></p>\n<p><span class="fm-spoiler">part two</span></p>'
		);
	});

	test("[colour=Orange] renders as the orange colour", () => {
		expect(legacy("colour")).toBe(
			'<p><span class="fm-color-orange">Event tonight</span></p>'
		);
	});

	test("mentions with spaces and legacy ids link to the profile", () => {
		const html = legacy("mentions");
		expect(html).toContain('href="/profiles/76561198000000001"');
		expect(html).toContain(">@home invasion</a>");
		expect(html).toContain('href="/profiles/76561198000000002"');
		expect(html).toContain(">@Hazard</a>.");
	});

	test("an emote with a dead URL shows its name", () => {
		expect(legacy("emotes")).toBe(
			'<p>gg <img class="fm-emote" src="https://media.titan.tf/emotes/gg.png" alt=":gg:" loading="lazy" /> <em>kappa</em></p>'
		);
	});

	test("raw HTML stays escaped", () => {
		const html = renderForumMarkdown(
			'[quote]<img src=x onerror="alert(1)">[/quote] [color=red]<script>x</script>[/color]',
			CTX,
			{ legacy: true }
		);
		expect(html).not.toContain("<img");
		expect(html).not.toContain("<script");
		expect(html).toContain("&lt;img src=x");
		expect(html).toContain("&lt;script&gt;");
	});
});

describe("new forum text", () => {
	test("renders as before: no legacy rewriting", () => {
		for (const md of [
			"[quote]not a tag here[/quote]",
			"Literal \\n typed",
			"[color=red]x[/color]",
			"&quot;typed entity&quot;",
		]) {
			expect(renderForumMarkdown(md, CTX)).toBe(renderForumMarkdown(md));
		}
		expect(renderForumMarkdown("[quote]x[/quote]", CTX)).toContain(
			"[quote]x[/quote]"
		);
		expect(renderForumMarkdown("Literal \\n typed")).toContain("\\n");
	});

	test("a spoiler over paragraphs hides all of them", () => {
		const md =
			"[spoiler]the [color: red]medic\n\ndid[/color] it\n\n- and\n- ran[/spoiler]\n\nbye";
		const html = renderForumMarkdown(md);
		expect(html).toContain(
			'<p><span class="fm-spoiler"><span class="fm-color-red">did</span> it</span></p>'
		);
		expect(html).toContain('<li><span class="fm-spoiler">ran</span></li>');
		expect(html).toContain("<p>bye</p>");
		// Nor does the thread's card give it away.
		expect(forumExcerpt(md)).not.toMatch(HIDDEN_WORDS_RE);
	});

	test("a tag on a line of its own leaves no empty spoiler", () => {
		expect(
			renderForumMarkdown("[spoiler]\n\none\n\n[/spoiler]").match(
				SPOILER_START_RE
			)
		).toHaveLength(1);
	});

	test("a spoiler that is never closed ends with its paragraph", () => {
		expect(renderForumMarkdown("[spoiler]one\n\ntwo").trim()).toBe(
			'<p><span class="fm-spoiler">one</span></p>\n<p>two</p>'
		);
	});

	test("only rows with a legacy id are legacy", () => {
		expect(isLegacyComment({ legacyId: 12 })).toBe(true);
		expect(isLegacyComment({ legacyId: null })).toBe(false);
		expect(isLegacyComment({})).toBe(false);
	});
});

describe("forumExcerpt", () => {
	test("old tag spellings are stripped from card excerpts", () => {
		expect(
			forumExcerpt(
				"[quote=Bob]hi[/quote] [colour=red]x[/colour] [spoiler=End]y[/spoiler]",
				300,
				CTX,
				{ legacy: true }
			)
		).toBe("Bob hi x End (spoiler)");
	});

	test("is plain text: entities decoded, names for mentions and emotes", () => {
		expect(
			forumExcerpt(
				"## Trading &quot;hat&quot; &gt; keys :kappa:\n@home invasion see https://example.com/x",
				300,
				CTX,
				{ legacy: true }
			)
		).toBe('Trading "hat" > keys kappa @home invasion see');
	});

	test("new text keeps its own spelling and length limit", () => {
		expect(forumExcerpt("**Bold** [quote]x[/quote]")).toBe(
			"Bold [quote]x[/quote]"
		);
		expect(forumExcerpt("one two three", 7)).toBe("one tw…");
	});
});
