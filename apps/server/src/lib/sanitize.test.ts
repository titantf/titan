// Plain-text previews never show raw markup.
//   cd apps/server && bun test src/lib/sanitize.test.ts
import { describe, expect, test } from "bun:test";

import {
	excerpt,
	previewSource,
	renderMarkdown,
	toPlainText,
} from "./sanitize";

describe("excerpt", () => {
	test("old titan.tf tags leave only their text", () => {
		expect(
			excerpt(
				"[center][color: orange]Server is pending migration[/color][/center]\n[center][color=green]Server has [b]moved[/b][/color][/center]"
			)
		).toBe("Server is pending migration Server has moved");
	});

	test("media tags and images drop out, spoilers stay hidden", () => {
		expect(
			excerpt(
				"Find the eggs. [img]https://titan.tf/egg.png[/img] [spoiler]It is Merasmus[/spoiler] [url=https://titan.tf]Play now[/url]"
			)
		).toBe("Find the eggs. (spoiler) Play now");
		expect(
			excerpt(
				"Summon the destruction. ![image description](https://titan.tf/egg.png \"')"
			)
		).toBe("Summon the destruction.");
		expect(excerpt("![a](https://titan.tf/a.png) Hello")).toBe("Hello");
	});

	test("brackets that are not tags stay", () => {
		expect(previewSource("[ENDED] New Year's Avatar 2019 Contest")).toBe(
			"[ENDED] New Year's Avatar 2019 Contest"
		);
		expect(excerpt("Use [b]bold[/b] and **bold**")).toBe("Use bold and bold");
	});
});

describe("toPlainText", () => {
	test("old titan.tf tags and Markdown images leave only their text", () => {
		expect(
			toPlainText(
				"[center][color: orange]Server moved[/color][/center] ![pic](https://titan.tf/a.png) <b>Join</b>"
			)
		).toBe("Server moved Join");
	});
});

describe("renderMarkdown links", () => {
	test("our own site stays in the tab", () => {
		for (const href of [
			"/forum",
			"https://titan.tf/docs/help",
			"https://universe.titan.tf/items",
		]) {
			expect(renderMarkdown(`[x](${href})`)).toBe(
				`<p><a href="${href}">x</a></p>\n`
			);
		}
	});

	test("an old relative link opens from the site root", () => {
		for (const [written, href] of [
			["plus", "/plus"],
			["patch/2.1.94", "/patch/2.1.94"],
			["../maps?q=koth", "/maps?q=koth"],
			["radar.titan.tf", "https://radar.titan.tf"],
			["fix.titan.tf/d/121", "https://fix.titan.tf/d/121"],
			["#top", "#top"],
			["?page=2", "?page=2"],
			["mailto:a@b.example", "mailto:a@b.example"],
		]) {
			expect(renderMarkdown(`[x](${written})`)).toBe(
				`<p><a href="${href}">x</a></p>\n`
			);
		}
	});

	test("a bare host name of another site is still an outside link", () => {
		expect(renderMarkdown("[x](example.com/a)")).toBe(
			'<p><a href="https://example.com/a" rel="nofollow noopener noreferrer ugc" target="_blank">x</a></p>\n'
		);
	});

	test("another site opens in a new tab, nofollow", () => {
		expect(renderMarkdown("[x](https://eviltitan.tf/a)")).toBe(
			'<p><a href="https://eviltitan.tf/a" rel="nofollow noopener noreferrer ugc" target="_blank">x</a></p>\n'
		);
	});
});
