// Steam BBCode to the site's rich text format, checked through the site's own
// renderer (the HTML a reader gets): every tag the group used, Steam's quirks
// (unclosed tags, emoticons, literal brackets) and the recorded posts.
//   cd apps/server && bun test src/services/updates/bbcode/convert.test.ts
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { renderRichTextSync } from "../../core/format";
import { clip, readBbcode, summaryOf, writeMarkdown } from "./convert";

const FIXTURES = join(import.meta.dir, "..", "fixtures", "steam-events");
const HTML_TAG_RE = /<[^>]+>/g;
const BBCODE_LEFT_RE =
	/\[\/?(b|i|u|h1|list|olist|url|table|tr|td|th|quote|code)\]/;
const MEDIA = (src: string) =>
	`/api/updates/media/${src.endsWith("NTBSWORD") ? "e" : "p"}.png`;

/** BBCode to the HTML the entry page shows. */
function html(bbcode: string) {
	const read = readBbcode(bbcode);
	const markdown = writeMarkdown(read, MEDIA);
	return { html: renderRichTextSync(markdown), markdown, read };
}

describe("tags", () => {
	test("headings go one level down (the page title is the h1)", () => {
		expect(html("[h1]Big[/h1]\r\n[h2]Mid[/h2]\r\n[h3]Small[/h3]").html).toBe(
			"<h2>Big</h2>\n<h3>Mid</h3>\n<h4>Small</h4>\n"
		);
	});

	test("bold, italic, strike; underline shows bold; nested styles", () => {
		expect(html("[b]a[/b] [i]b[/i] [strike]c[/strike] [u]d[/u]").html).toBe(
			"<p><strong>a</strong> <em>b</em> <del>c</del> <strong>d</strong></p>\n"
		);
		expect(html("[b]one [i]two[/i][/b]").html).toBe(
			"<p><strong>one</strong> <em><strong>two</strong></em></p>\n"
		);
	});

	test("emphasis keeps its spaces outside, so Markdown still sees it", () => {
		expect(html("x[b] spaced [/b]y").html).toBe(
			"<p>x <strong>spaced</strong> y</p>\n"
		);
	});

	test("links: with and without an address, bare addresses, outside targets", () => {
		const out = html(
			"[url=https://titan.tf/blog/70]Read on[/url] and [url]https://example.com/a_b[/url] or https://example.org/x."
		).html;
		expect(out).toContain(
			'<a href="https://titan.tf/blog/70" rel="nofollow noopener noreferrer ugc" target="_blank">Read on</a>'
		);
		expect(out).toContain('href="https://example.com/a_b"');
		expect(out).toContain('href="https://example.org/x"');
		expect(out).toContain("</a>.</p>");
	});

	test("an address the site does not link (steam://) is shown as text", () => {
		const out = html("[url=steam://connect/1.2.3.4:27015]Join[/url]").html;
		expect(out).toBe(
			"<p>Join (<code>steam://connect/1.2.3.4:27015</code>)</p>\n"
		);
	});

	test("bulleted, numbered and nested lists; items over several lines", () => {
		const out = html(
			"[list]\r\n[*] one\r\nmore\r\n[*] two\r\n[list][*]inner[/list]\r\n[/list]\r\n[olist][*]a[*]b[/olist]"
		).html;
		expect(out).toContain(
			"<ul>\n<li>one<br />more</li>\n<li>two<ul>\n<li>inner</li>\n</ul>\n</li>\n</ul>"
		);
		expect(out).toContain("<ol>\n<li>a</li>\n<li>b</li>\n</ol>");
	});

	test("an unclosed list closes at the end", () => {
		expect(html("[list][*]a[*]b").html).toBe(
			"<ul>\n<li>a</li>\n<li>b</li>\n</ul>\n"
		);
	});

	test("quotes keep the quoted name as a first bold line", () => {
		expect(html("[quote=myst;123]Hello[/quote]").html).toBe(
			"<blockquote>\n<p><strong>myst</strong></p>\n<p>Hello</p>\n</blockquote>\n"
		);
	});

	test("spoilers", () => {
		expect(html("[spoiler][i]hidden[/i][/spoiler]").html).toBe(
			'<p><span aria-expanded="false" aria-label="Spoiler, press to reveal" class="spoiler" role="button" tabindex="0"><em>hidden</em></span></p>\n'
		);
	});

	test("tables, with a cell left unclosed", () => {
		const out = html(
			"[table]\r\n[tr]\r\n\t[th]Server[/th]\r\n\t[th]IP\r\n[/tr]\r\n[tr]\r\n\t[td]Deathrun[/td]\r\n\t[td]1.2.3.4:27000[/td]\r\n[/tr]\r\n[/table]"
		).html;
		expect(out).toContain("<thead>\n<tr>\n<th>Server</th>\n<th>IP</th>");
		expect(out).toContain("<td>Deathrun</td>\n<td>1.2.3.4:27000</td>");
	});

	test("code keeps its text as written", () => {
		expect(html("[code]\r\nJoin: 1.2.3.4 *x*\r\n[/code]").html).toBe(
			"<pre><code>Join: 1.2.3.4 *x*\n</code></pre>\n"
		);
	});

	test("pictures and emoticons are our copies; emoticons sit inline", () => {
		const { html: out, read } = html(
			"Hi ːNTBSWORDː [img]https://cdn.example/x.png[/img]"
		);
		expect(read.images).toEqual([
			{
				emoticon: true,
				src: "https://community.fastly.steamstatic.com/economy/emoticon/NTBSWORD",
			},
			{ emoticon: false, src: "https://cdn.example/x.png" },
		]);
		expect(out).toBe(
			'<p>Hi <img src="/api/updates/media/e.png" alt=":NTBSWORD:" loading="lazy" class="emote" /> <img src="/api/updates/media/p.png" alt="" loading="lazy" /></p>\n'
		);
	});

	test("a video link alone on its line is embedded; one in a sentence stays a link", () => {
		const { html: out, read } = html(
			"Watch:\r\nhttps://www.youtube.com/watch?v=abcdefghijk\r\nor see https://youtu.be/zyxwvutsrqp here"
		);
		expect(read.videos).toEqual([
			"https://www.youtube-nocookie.com/embed/abcdefghijk",
		]);
		expect(out).toContain(
			'<div class="embed"><iframe src="https://www.youtube-nocookie.com/embed/abcdefghijk" allowfullscreen="true" loading="lazy"></iframe></div>'
		);
		expect(out).toContain('href="https://youtu.be/zyxwvutsrqp"');
	});

	test("[previewyoutube] embeds", () => {
		expect(
			readBbcode("[previewyoutube=abcdefghijk;full][/previewyoutube]").videos
		).toEqual(["https://www.youtube-nocookie.com/embed/abcdefghijk"]);
	});
});

describe("text Steam showed as written stays as written", () => {
	test("Markdown characters, line starts and the site's own tags", () => {
		const out = html(
			"*LIMITED TIME* _x_ # not a heading\r\n1. not a list\r\n- nor this\r\n> nor a quote\r\nSurround it with [center] and [/center], [video] and [/video] or [spoiler]x[/spoiler]."
		).html;
		expect(out).toBe(
			'<p>*LIMITED TIME* _x_ # not a heading<br />1. not a list<br />- nor this<br />&gt; nor a quote<br />Surround it with [center] and [/center], [video] and [/video] or <span aria-expanded="false" aria-label="Spoiler, press to reveal" class="spoiler" role="button" tabindex="0">x</span>.</p>\n'
		);
	});

	test("unknown bracket words are text: [major].[minor] and [1920x1080]", () => {
		expect(html("[b][major].[minor][/b] at [1920x1080]").html).toBe(
			"<p><strong>[major].[minor]</strong> at [1920x1080]</p>\n"
		);
	});

	test("raw HTML is text, never markup", () => {
		expect(html('<script>alert(1)</script> & <b onclick="x">').html).toBe(
			'<p>&lt;script&gt;alert(1)&lt;/script&gt; &amp; &lt;b onclick="x"&gt;</p>\n'
		);
	});

	test("indented lines are not code blocks", () => {
		expect(html("\t\tindented\r\n    four spaces").html).toBe(
			"<p>indented<br />four spaces</p>\n"
		);
	});
});

describe("summary", () => {
	test("one line from the prose, headings left out, cut at a word", () => {
		const read = readBbcode(`[h1]Title[/h1]\r\n${"word ".repeat(60)}`);
		const summary = summaryOf(read, "fallback");
		expect(summary.startsWith("word word")).toBe(true);
		expect(summary.endsWith("…")).toBe(true);
		expect(summary.length).toBeLessThanOrEqual(200);
		expect(summaryOf(readBbcode(""), "The title")).toBe("The title");
		expect(clip("short")).toBe("short");
	});
});

describe("recorded Steam posts", () => {
	const posts = readdirSync(FIXTURES).map(
		(file) =>
			JSON.parse(readFileSync(join(FIXTURES, file), "utf8")) as {
				announcement_body: { body: string; gid: string; headline: string };
			}
	);
	const byId = new Map(
		posts.map((p) => [p.announcement_body.gid, p.announcement_body])
	);
	const convert = (id: string) => html(byId.get(id)?.body ?? "");

	test("every recorded post converts with no BBCode left over", () => {
		expect(posts.length).toBe(10);
		for (const post of posts) {
			const { html: out } = html(post.announcement_body.body);
			const text = out.replace(HTML_TAG_RE, "");
			expect(text).not.toMatch(BBCODE_LEFT_RE);
			expect(text.trim().length).toBeGreaterThan(0);
		}
	});

	test("the oldest post: code block and list", () => {
		const out = convert("860561626173798983").html;
		expect(out).toContain("<pre><code>Join the Server: 209.58.178.79:27032");
		expect(out).toContain("<h2>How does it work?</h2>");
		expect(out).toContain("<ul>");
	});

	test("server table, quote with a name, spoiler, numbered list", () => {
		expect(convert("1571059408597441106").html).toContain("<td>Deathrun</td>");
		expect(convert("1643122706205982489").html).toContain(
			"<blockquote>\n<p><strong>myst</strong></p>"
		);
		expect(convert("2995333111404472470").html).toContain(
			'<span aria-expanded="false" aria-label="Spoiler, press to reveal" class="spoiler" role="button" tabindex="0"><em>No one cares about Gas Passer</em></span>'
		);
		expect(convert("1645382930989207179").html).toContain("<ol>");
	});

	test("emoticon post and the posts that quote the site's own tags", () => {
		const emoticon = convert("1591373163217171748");
		expect(emoticon.read.images).toEqual([
			{
				emoticon: true,
				src: "https://community.fastly.steamstatic.com/economy/emoticon/NTBSWORD",
			},
		]);
		expect(emoticon.html).toContain('class="emote"');
		expect(convert("1683670956766799638").html).toContain(
			"[center] and [/center]"
		);
		expect(convert("1690425087600314160").html).toContain(
			"[video] and [/video]"
		);
	});
});
