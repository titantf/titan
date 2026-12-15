// Broken and pasted markup in old posts. The patterns are real ones from live
// posts and comments; names, addresses and chatter are made up.
import { describe, expect, test } from "bun:test";
import { normalizeLegacyMarkup } from "./legacy-markup";
import { repairLegacyMarkup, splitAfterVideos } from "./legacy-repair";

const VIDEO = "https://youtu.be/abcdefghijk";
const PNG = "https://media.titan.tf/legacy/shot.png";

describe("pasted HTML", () => {
	test("YouTube embed code is the video", () => {
		const embed =
			'<div style="text-align:center"><iframe width="560" height="315" src="https://www.youtube.com/embed/abcdefghijk?start=3" title="YouTube video player" frameborder="0" allowfullscreen></iframe></div>';
		expect(repairLegacyMarkup(embed).trim()).toBe(
			"[video]https://www.youtube.com/embed/abcdefghijk?start=3[/video]"
		);
	});

	test("line breaks, rules, headings and paragraphs become Markdown", () => {
		expect(repairLegacyMarkup("one<br>two<br/>three")).toBe("one\ntwo\nthree");
		expect(repairLegacyMarkup("<h4>Rules</h4>No mic spam<hr>bye")).toBe(
			"\n\n#### Rules\n\nNo mic spam\n\n---\n\nbye"
		);
		expect(repairLegacyMarkup("<p>hi</p>").trim()).toBe("hi");
	});

	test("an image tag is the image, `scr` too; any other file is a link", () => {
		expect(repairLegacyMarkup(`<img src="${PNG}" alt="my hat">`)).toBe(
			`![my hat](${PNG})`
		);
		expect(repairLegacyMarkup(`<img scr="${PNG}">`)).toBe(`![](${PNG})`);
		expect(repairLegacyMarkup('<img src="https://example.com/album">')).toBe(
			"[https://example.com/album](<https://example.com/album>)"
		);
	});

	test("other tags and odd image sources are left for the renderer to escape", () => {
		for (const html of [
			"<script>x</script>",
			'<img src=x onerror="alert(1)">',
			'<img src="javascript:alert(1)">',
			"<b>hi</b>",
		]) {
			expect(repairLegacyMarkup(html)).toBe(html);
		}
	});
});

describe("images", () => {
	test("the address typed beside the button's text", () => {
		for (const broken of [
			`![image description](${PNG}( "image title")`,
			`![image description](${PNG}"image title")`,
			`![image description]( ${PNG} (image "image title")`,
			`![image description] (${PNG})`,
		]) {
			expect(repairLegacyMarkup(broken)).toBe(`![image description](${PNG})`);
		}
	});

	test("the button's text with no address goes", () => {
		expect(
			repairLegacyMarkup('look ![image description]( "image title")')
		).toBe("look ");
	});

	test("working images stay exactly", () => {
		for (const fine of [
			`![a](${PNG})`,
			`![a](${PNG} "title")`,
			"![a](https://example.com/hat_(red).png)",
		]) {
			expect(repairLegacyMarkup(fine)).toBe(fine);
		}
	});
});

describe("videos", () => {
	test("open, misspelt, unslashed and empty tags", () => {
		const tag = `[video]${VIDEO}[/video]`;
		for (const broken of [
			`[video]${VIDEO}`,
			`[vide0]${VIDEO}[/vide0]`,
			`[video]${VIDEO}[video]`,
			`[video][/video] ${VIDEO}`,
			tag,
		]) {
			expect(repairLegacyMarkup(broken)).toBe(tag);
		}
		expect(repairLegacyMarkup("gg [video][/video]")).toBe("gg ");
	});

	test("two videos in a row keep both", () => {
		const two = `[video]${VIDEO}[/video]\n[video]${VIDEO}2[/video]`;
		expect(repairLegacyMarkup(two)).toBe(two);
	});

	test("a post about the tag stays text", () => {
		const text = "put [video] before a link and [/video] after";
		expect(repairLegacyMarkup(text)).toBe(text);
	});

	test("text after a video starts a new block", () => {
		expect(splitAfterVideos(`[video]${VIDEO}[/video] so good`)).toBe(
			`[video]${VIDEO}[/video]\n\nso good`
		);
	});
});

describe("headings, bold and items", () => {
	test("a heading without its space", () => {
		expect(repairLegacyMarkup("###Patch notes")).toBe("### Patch notes");
		// One # is a hashtag.
		expect(repairLegacyMarkup("#titan")).toBe("#titan");
	});

	test("spaces inside and no space after the bold marks", () => {
		expect(repairLegacyMarkup("** Trade rules **")).toBe("**Trade rules**");
		expect(repairLegacyMarkup("_** anime**_")).toBe("_**anime**_");
		expect(repairLegacyMarkup("- **Download:**https://example.com/a")).toBe(
			"- **Download:** https://example.com/a"
		);
	});

	test("bold marks left alone on a line or never opened go", () => {
		expect(repairLegacyMarkup("hello\n\n**\nWHAT IS THAT**")).toBe(
			"hello\n\n\nWHAT IS THAT"
		);
		expect(repairLegacyMarkup("**")).toBe("**");
	});

	test("proper bold, over two lines too, and censored words stay", () => {
		for (const text of [
			"**bold** and **more**",
			"**one line\nand the next**",
			"use your f***ing crits",
			"2 ** 3 ** 4",
		]) {
			expect(repairLegacyMarkup(text)).toBe(text);
		}
	});

	test("!item with a name shows the name; ids stay for the renderer", () => {
		expect(repairLegacyMarkup("selling !item Golden Wrench")).toBe(
			"selling **Golden Wrench**"
		);
		expect(repairLegacyMarkup("!item 1042")).toBe("!item 1042");
	});
});

test("code is left as typed", () => {
	const code = "`<br>` and `[video]https://youtu.be/x`";
	expect(normalizeLegacyMarkup(code, "rich")).toBe(code);
	expect(normalizeLegacyMarkup(code, "forum")).toBe(code);
});
