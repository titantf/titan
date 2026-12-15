import { describe, expect, test } from "bun:test";
import { renderContentMarkdown, renderRichTextSync } from "./format";
import { liftHeadingCenter } from "./legacy-center";

const OLD_POST = [
	"# [center]The thirst for destruction must be _quenched_.[/center]",
	"",
	"#### [center]Teaser[/center]",
	"[center][video]https://www.youtube.com/watch?v=wkQYqu_aidY[/video][/center]",
	"",
	"[video]https://www.youtube.com/watch?v=gFzsmiiY6aM[/video]",
].join("\n");
const CENTRED_H3_RE = /^<div class="text-center"><h3>Media<\/h3>\s*<\/div>/;
const RAW_TAG_RE = /\[\/?(center|video)/i;
const CODE_KEPT_RE = /<code>\s?\[center\]x\[\/center\]<\/code>/;

describe("old editor BBCode in published content", () => {
	test("headings wrapped in [center] become a centred heading", () => {
		expect(liftHeadingCenter("## [center]Media[/center]")).toBe(
			"[center]\n## Media\n[/center]"
		);
		expect(liftHeadingCenter("`## [center]x[/center]`")).toBe(
			"`## [center]x[/center]`"
		);
		expect(renderContentMarkdown("### [center]Media[/center]")).toMatch(
			CENTRED_H3_RE
		);
	});

	test("an old blog body shows no raw tags and embeds its videos", () => {
		for (const html of [
			renderContentMarkdown(OLD_POST),
			renderRichTextSync(OLD_POST),
		]) {
			expect(html).not.toMatch(RAW_TAG_RE);
			expect(html).toContain(
				'src="https://www.youtube-nocookie.com/embed/wkQYqu_aidY'
			);
			expect(html).toContain("youtube-nocookie.com/embed/gFzsmiiY6aM");
			expect(html).toContain("<em>quenched</em>");
		}
	});

	test("an unpaired centre tag is dropped, code is left alone", () => {
		const html = renderContentMarkdown("hello [center]world");
		expect(html).not.toContain("[center]");
		expect(html).toContain("world");
		expect(renderContentMarkdown("`[center]x[/center]`")).toMatch(CODE_KEPT_RE);
	});

	test("task boxes still render in content bodies", () => {
		const html = renderContentMarkdown("- [x] done");
		expect(html).toContain('type="checkbox"');
		expect(html).toContain("disabled");
	});
});
