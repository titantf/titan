// Meta descriptions of post pages: plain text, spoilers never leak.
import { describe, expect, test } from "bun:test";

import { decodeEntities, htmlToPlainText } from "./html-text";

const SPOILER =
	'<span aria-expanded="false" aria-label="Spoiler, press to reveal" class="spoiler" role="button" tabindex="0">';

describe("htmlToPlainText", () => {
	test("blocks and line breaks become single spaces", () => {
		expect(
			htmlToPlainText(
				'<h3>S&amp;Box Key</h3>\n<p>2EC4B99C</p>\n<h5>Claim it fast!</h5>\n<p><a href="https://asset.party/">link</a><br />next</p>\n'
			)
		).toBe("S&Box Key 2EC4B99C Claim it fast! link next");
	});

	test("spoiler content is masked, nested markup included", () => {
		const html = `<p>The most often said lie</p>\n<h1>${SPOILER}"I'm <span class="text-danger">okay</span>."</span></h1>\n<p>${SPOILER}secret</span> after</p>`;
		expect(htmlToPlainText(html)).toBe(
			"The most often said lie (spoiler) (spoiler) after"
		);
		expect(htmlToPlainText(html, "")).toBe("The most often said lie after");
	});

	test("a block spoiler is masked as a whole, nested divs included", () => {
		const block = SPOILER.replace("<span", "<div");
		const html = `<p>intro</p>\n${block}<p>para one</p>\n<ul>\n<li>a</li>\n</ul><div class="embed"><iframe src="https://www.youtube-nocookie.com/embed/x"></iframe></div></div><p>after</p>`;
		expect(htmlToPlainText(html)).toBe("intro (spoiler) after");
	});

	test("the forum's spoilers are masked too", () => {
		expect(
			htmlToPlainText('<p>it was <span class="fm-spoiler">the medic</span></p>')
		).toBe("it was (spoiler)");
	});

	test("other spans keep their text", () => {
		expect(
			htmlToPlainText(
				'<div class="text-center"><p><span class="text-danger">Server restart</span></p></div>'
			)
		).toBe("Server restart");
	});

	test("escaped markup stays text", () => {
		expect(
			htmlToPlainText("<p>&lt;b&gt;bold&lt;/b&gt; &quot;x&quot;</p>")
		).toBe('<b>bold</b> "x"');
		expect(htmlToPlainText("")).toBe("");
	});
});

describe("decodeEntities", () => {
	test("named and numeric entities; invalid ones stay as written", () => {
		expect(decodeEntities("&amp;&#39;&#x41;&nbsp;&copy;")).toBe("&'A &copy;");
		expect(decodeEntities("&#99999999;")).toBe("&#99999999;");
	});
});
