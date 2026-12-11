// Feed text rendering: posts imported from the legacy site (real titan.tf
// samples, byte for byte as stored) render the way the old site showed them;
// new Markdown posts render exactly as before.
import { describe, expect, test } from "bun:test";
import { fixLegacyText } from "@hype/db/lib/legacy-content";

import { excerpt } from "../../lib/sanitize";
import { renderContentMarkdown } from "../core/format";
import {
	contentExcerpt,
	contentPlainSource,
	contentText,
	demoteLoneHeading,
	renderContentHtml,
} from "./content-text";

/** Raw `message` values of imported posts (see the Following feed report). */
const RAW = {
	claim:
		"### S&Box Key\\n2EC4B99C-6A0D-40C9-AF82-DAF3FAF9F44F\\n\\n##### Claim it fast!\\nhttps://asset.party/~invitecode",
	color: "[center][color: red]Server restart[/color][/center]",
	html: "<b>bold</b> \\n line",
	image:
		'![image description](https://media.titan.tf/legacy/discord/774245036170412074-1078879635665850398-image.png \\"image title\\")',
	lie: 'The most often said lie\\n\\n# [spoiler]\\"I\\\'m okay.\\"[/spoiler]\\n\\n[spoiler]The most often said lie is, \\"I\\\'m okay.\\"[/spoiler]',
	servers:
		"Servers are down due to SourceMod\\n\\nWe\\'ll update again.\\n\\nYou can keep track here:\\n[GitHub Issue](https://github.com/alliedmodders/sourcemod/issues/2264)",
	tenK: "# 10k players!",
	video:
		"#### It ain\\'t big enough...\\n\\n[video=youtube]https://www.youtube.com/watch?v=pamgs-9cxQ0[/video]",
} as const;

const SPOILER_OPEN =
	'<span aria-expanded="false" aria-label="Spoiler, press to reveal" class="spoiler" role="button" tabindex="0">';

const legacy = (message: string) => ({ legacyId: 5170, message });
const fixed = (message: string) => ({
	legacyId: 5170,
	legacyTextFixedAt: new Date("2026-12-09T08:00:00Z"),
	message: fixLegacyText(message),
});

describe("legacy posts", () => {
	test("escaped line breaks become paragraphs, each heading on its own line", () => {
		const html = renderContentHtml(legacy(RAW.claim));
		expect(html).toBe(
			'<h3>S&amp;Box Key</h3>\n<p>2EC4B99C-6A0D-40C9-AF82-DAF3FAF9F44F</p>\n<h5>Claim it fast!</h5>\n<p><a href="https://asset.party/~invitecode" rel="nofollow noopener noreferrer ugc" target="_blank">https://asset.party/~invitecode</a></p>\n'
		);
		expect(html).not.toContain("\\n");
		expect(html).not.toContain("#");
	});

	test("escaped quotes and apostrophes are restored", () => {
		const html = renderContentHtml(legacy(RAW.servers));
		expect(html).toContain("<p>We'll update again.</p>");
		expect(html).toContain(
			'<a href="https://github.com/alliedmodders/sourcemod/issues/2264"'
		);
		expect(renderContentHtml(legacy(RAW.image))).toBe(
			'<p><img src="https://media.titan.tf/legacy/discord/774245036170412074-1078879635665850398-image.png" alt="image description" title="image title" loading="lazy" /></p>\n'
		);
	});

	test("spoilers are click-to-reveal buttons, not raw tags", () => {
		const html = renderContentHtml(legacy(RAW.lie));
		expect(html).toBe(
			`<p>The most often said lie</p>\n<h1>${SPOILER_OPEN}"I'm okay."</span></h1>\n<p>${SPOILER_OPEN}The most often said lie is, "I'm okay."</span></p>\n`
		);
		expect(html).not.toContain("[spoiler]");
	});

	test("a post that is only a short heading reads as bold body text", () => {
		expect(renderContentHtml(legacy(RAW.tenK))).toBe(
			"<p><strong>10k players!</strong></p>"
		);
	});

	test("[video=host], [center] and [color: x] render as on titan.tf", () => {
		expect(renderContentHtml(legacy(RAW.video))).toBe(
			'<h4>It ain\'t big enough...</h4>\n<div class="embed"><iframe src="https://www.youtube-nocookie.com/embed/pamgs-9cxQ0" allowfullscreen="true" loading="lazy"></iframe></div>'
		);
		expect(renderContentHtml(legacy(RAW.color))).toBe(
			'<div class="text-center"><p><span class="text-danger">Server restart</span></p>\n</div>'
		);
	});

	test("raw HTML stays escaped text", () => {
		expect(renderContentHtml(legacy(RAW.html))).toBe(
			"<p>&lt;b&gt;bold&lt;/b&gt;<br />line</p>\n"
		);
	});

	test("a row fixed by the script renders the same and is not unescaped twice", () => {
		for (const raw of Object.values(RAW)) {
			expect(renderContentHtml(fixed(raw))).toBe(
				renderContentHtml(legacy(raw))
			);
			expect(contentText(fixed(raw))).toBe(contentText(legacy(raw)));
		}
		const windows = fixed("Path: C:\\\\new\\\\folder");
		expect(contentText(windows)).toBe("Path: C:\\new\\folder");
		expect(renderContentHtml(windows)).toBe("<p>Path: C:\\new\\folder</p>\n");
	});

	test("the API text is the clean text", () => {
		expect(contentText(legacy(RAW.servers))).toBe(fixLegacyText(RAW.servers));
		expect(contentText(legacy(""))).toBe("");
		expect(renderContentHtml(legacy(""))).toBe("");
	});

	test("previews are plain text with spoilers hidden", () => {
		expect(contentExcerpt(legacy(RAW.lie), 200)).toBe(
			"The most often said lie (spoiler) (spoiler)"
		);
		expect(contentPlainSource(legacy(RAW.lie))).toBe(
			"The most often said lie\n\n# (spoiler)\n\n(spoiler)"
		);
		expect(contentExcerpt(legacy(RAW.claim), 40)).toBe(
			"S&amp;Box Key 2EC4B99C-6A0D-40C9-AF82-D…"
		);
		// Still HTML-escaped, like excerpt(): RSS and other HTML sinks stay safe.
		expect(contentExcerpt(legacy(RAW.html), 200)).toBe(
			"&lt;b&gt;bold&lt;/b&gt; line"
		);
		expect(contentExcerpt(legacy(RAW.tenK), 200)).toBe("10k players!");
	});
});

describe("new Markdown posts are unchanged", () => {
	const NEW = [
		"# Big news\n\nSome **bold** and [spoiler]x[/spoiler]",
		"Line one\nline two `\\n` code",
		"## Heading only",
		"It isn\\'t escaped: C:\\\\temp and \\n stay as typed",
		"[center]typed brackets[/center] and [color: red]x[/color]",
		"- one\n- two\n\n> quote with [link](https://titan.tf)",
	];

	test("same HTML as the Markdown renderer", () => {
		for (const message of NEW) {
			expect(renderContentHtml({ message })).toBe(
				renderContentMarkdown(message)
			);
			expect(renderContentHtml({ legacyId: null, message })).toBe(
				renderContentMarkdown(message)
			);
		}
		expect(renderContentHtml({ message: "## Heading only" })).toBe(
			"<h2>Heading only</h2>\n"
		);
	});

	test("same text and excerpts as before", () => {
		for (const message of NEW) {
			expect(contentText({ message })).toBe(message);
			expect(contentPlainSource({ message })).toBe(message);
			expect(contentExcerpt({ message }, 80)).toBe(excerpt(message, 80));
		}
	});
});

describe("demoteLoneHeading", () => {
	test("only a single whole heading is demoted", () => {
		expect(demoteLoneHeading("<h2>Hi <em>there</em></h2>\n")).toBe(
			"<p><strong>Hi <em>there</em></strong></p>"
		);
		const two = "<h1>One</h1>\n<h1>Two</h1>\n";
		expect(demoteLoneHeading(two)).toBe(two);
		const mixed = "<h1>One</h1>\n<p>text</p>\n";
		expect(demoteLoneHeading(mixed)).toBe(mixed);
	});
});
