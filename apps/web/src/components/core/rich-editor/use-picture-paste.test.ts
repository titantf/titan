/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { createPlateEditor } from "platejs/react";

import {
	basePlugins,
	markdownToValue,
	valueToMarkdown,
} from "@/components/core/rich-editor/markdown";
import {
	insertPictures,
	uploadInOrder,
} from "@/components/core/rich-editor/use-picture-paste";
import { PictureError } from "@/lib/media-upload";

const A = "https://media.example.com/uploads/a.webp";
const B = "https://media.example.com/uploads/b.webp";

const open = (markdown: string) =>
	createPlateEditor({ plugins: basePlugins, value: markdownToValue(markdown) });
const text = (editor: ReturnType<typeof open>) =>
	valueToMarkdown(editor.children).trimEnd();

/** The caret at the end of paragraph `line`. */
const caretAt = (editor: ReturnType<typeof open>, line: number) => {
	editor.tf.select(editor.api.end([line]));
	return editor.selection;
};

describe("several pictures at once", () => {
	const files = (count: number) =>
		Array.from({ length: count }, (_, at) => new File(["x"], `${at}`));
	/** Stores every file but number 1, which fails with `error`. */
	const failingAt1 = (error: Error) => (file: File) =>
		file.name === "1"
			? Promise.reject(error)
			: Promise.resolve({ url: file.name });

	test("one that is refused leaves the others, and says so", async () => {
		const { problem, urls } = await uploadInOrder(
			files(3),
			failingAt1(new PictureError("Too large."))
		);
		expect(urls).toEqual(["0", "2"]);
		expect(problem).toBe("Too large. 1 of 3 pictures not added.");
	});

	test("without a connection the rest is not tried", async () => {
		const { problem, urls } = await uploadInOrder(
			files(3),
			failingAt1(new TypeError("Failed to fetch"))
		);
		expect(urls).toEqual(["0"]);
		expect(problem).toContain("2 of 3 pictures not added.");
	});

	test("more than ten: the first ten, and the limit in words", async () => {
		const { problem, urls } = await uploadInOrder(files(12), (file) =>
			Promise.resolve({ url: file.name })
		);
		expect(urls).toHaveLength(10);
		expect(problem).toBe(
			"At most 10 pictures at once. 2 of 12 pictures not added."
		);
	});
});

describe("pictures put into the text", () => {
	test("an empty post: the picture, then a line to go on typing", () => {
		const editor = open("");
		insertPictures(editor, [A], caretAt(editor, 0));
		expect(text(editor)).toBe(`![](${A})`);
		expect(editor.children).toHaveLength(2);
		expect(editor.selection?.focus.path[0]).toBe(1);
	});

	test("in the middle: below the line of the caret, in their order", () => {
		const editor = open("one\n\ntwo");
		insertPictures(editor, [A, B], caretAt(editor, 0));
		expect(text(editor)).toBe(`one\n\n![](${A})\n\n![](${B})\n\ntwo`);
		expect(editor.selection?.focus.path[0]).toBe(3);
	});

	test("the writer went on elsewhere: the caret stays there", () => {
		const editor = open("one\n\ntwo");
		const at = caretAt(editor, 0);
		caretAt(editor, 1);
		insertPictures(editor, [A], at);
		expect(text(editor)).toBe(`one\n\n![](${A})\n\ntwo`);
		// Still at the end of "two", one line further down.
		expect(editor.selection?.focus).toEqual({ offset: 3, path: [2, 0] });
	});

	test("no place, or one that is gone: at the end", () => {
		const editor = open("one");
		insertPictures(editor, [A], null);
		expect(text(editor)).toBe(`one\n\n![](${A})`);
		const shorter = open("one");
		const gone = { offset: 0, path: [7, 0] };
		insertPictures(shorter, [A], { anchor: gone, focus: gone });
		expect(text(shorter)).toBe(`one\n\n![](${A})`);
	});
});
