import type { RichEditorHandle } from "./types";

/** One call of a toolbar, to run on the editor once it is there. */
export type EditorCall = (editor: RichEditorHandle) => void;

/**
 * The commands of an editor that has not loaded yet: `run` gets each call, to
 * start the load and pass the call on, so no press of a tool is lost.
 */
export const waitingHandle = (
	run: (call: EditorCall) => void
): RichEditorHandle => ({
	focus: () => run((editor) => editor.focus()),
	insertImage: (url, alt) => run((editor) => editor.insertImage(url, alt)),
	insertItem: (name, target) =>
		run((editor) => editor.insertItem(name, target)),
	insertLink: (url) => run((editor) => editor.insertLink(url)),
	insertPage: (target) => run((editor) => editor.insertPage(target)),
	insertRule: () => run((editor) => editor.insertRule()),
	insertText: (text) => run((editor) => editor.insertText(text)),
	startMention: () => run((editor) => editor.startMention()),
	toggleCodeBlock: () => run((editor) => editor.toggleCodeBlock()),
	toggleHeading: (level) => run((editor) => editor.toggleHeading(level)),
	toggleList: (style) => run((editor) => editor.toggleList(style)),
	toggleMark: (mark) => run((editor) => editor.toggleMark(mark)),
	toggleQuote: () => run((editor) => editor.toggleQuote()),
	wrapText: (before, after, fallback) =>
		run((editor) => editor.wrapText(before, after, fallback)),
});
