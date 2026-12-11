// Tracking pixels in tickets: external images are shown as links, not loaded.
import { describe, expect, test } from "bun:test";

import { renderMarkdown } from "../../lib/sanitize";
import { linkExternalImages } from "./content";

const noEmotes = () => false;

describe("linkExternalImages", () => {
	test("an external image becomes a link with its alt text", () => {
		const html = linkExternalImages(
			renderMarkdown("look ![pixel <x>](https://evil.example/p.gif)"),
			noEmotes
		);
		expect(html).not.toContain("<img");
		expect(html).toContain('href="https://evil.example/p.gif"');
		expect(html).toContain('rel="nofollow noopener noreferrer ugc"');
		expect(html).toContain("[image: pixel &lt;x&gt;]");
	});

	test("same-site images and emotes stay inline", () => {
		const html = linkExternalImages(
			renderMarkdown(
				"![a](/assets/images/items/hat.png) ![:kek:](https://cdn.example.com/kek.png)"
			),
			(src) => src === "https://cdn.example.com/kek.png"
		);
		expect(html.match(/<img/gu)).toHaveLength(2);
	});

	test("a forged emote alt text does not keep a foreign image inline", () => {
		const html = linkExternalImages(
			renderMarkdown("![:kek:](https://evil.example/p.gif)"),
			noEmotes
		);
		expect(html).not.toContain("<img");
	});

	test("protocol-relative sources are not same-site", () => {
		expect(
			linkExternalImages('<p><img src="//evil.example/p.gif"></p>', noEmotes)
		).not.toContain("<img");
	});
});
