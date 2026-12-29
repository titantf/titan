import { describe, expect, test } from "bun:test";
import { createSlateEditor } from "platejs";

import {
	basePlugins,
	markdownToValue,
	valueToMarkdown,
} from "@/components/core/rich-editor/markdown";
import { wrapSelection } from "@/components/core/rich-editor/wrap-selection";

/** `markdown` with all of its text selected and made a spoiler. */
function spoiler(markdown: string): string {
	const editor = createSlateEditor({
		plugins: basePlugins,
		value: markdownToValue(markdown),
	});
	const anchor = editor.api.start([]);
	const focus = editor.api.end([]);
	if (!(anchor && focus)) {
		throw new Error("no text");
	}
	editor.tf.select({ anchor, focus });
	wrapSelection(editor, "[spoiler]", "[/spoiler]", "text");
	return valueToMarkdown(editor.children);
}

describe("tags around the selected text", () => {
	test("links, mentions and bold words stay", () => {
		for (const markdown of [
			"plain words",
			"see [titan](https://titan.tf) **now**",
			"[titan](https://titan.tf)",
			"gg @[Ana Lee](/u/76561190000000001)",
		]) {
			expect(spoiler(markdown)).toBe(`[spoiler]${markdown}[/spoiler]`);
		}
	});

	test("each paragraph gets its own tags", () => {
		expect(spoiler("one\n\ntwo")).toBe(
			"[spoiler]one[/spoiler]\n\n[spoiler]two[/spoiler]"
		);
	});

	test("with nothing selected the sample text goes in", () => {
		expect(spoiler("")).toBe("[spoiler]text[/spoiler]");
	});
});
