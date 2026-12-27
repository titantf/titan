/// <reference types="bun" />
import { expect, test } from "bun:test";

import type { RichEditorHandle } from "./types";
import { type EditorCall, waitingHandle } from "./waiting-handle";

test("presses made before the editor loaded reach it in order, with what they carry", () => {
	const calls: EditorCall[] = [];
	const waiting = waitingHandle((call) => calls.push(call));
	waiting.toggleMark("bold");
	waiting.insertImage("https://example.com/a.png", "A hat");
	waiting.insertText(":smile:");
	waiting.wrapText("[spoiler]", "[/spoiler]", "text");

	const seen: unknown[] = [];
	const editor = new Proxy({} as RichEditorHandle, {
		get:
			(_, name) =>
			(...args: unknown[]) =>
				seen.push([name, ...args]),
	});
	for (const call of calls) {
		call(editor);
	}
	expect(seen).toEqual([
		["toggleMark", "bold"],
		["insertImage", "https://example.com/a.png", "A hat"],
		["insertText", ":smile:"],
		["wrapText", "[spoiler]", "[/spoiler]", "text"],
	]);
});
