/**
 * Puts the forum's tags (`[spoiler]`, `[center]`, `[color: red]`) around the
 * selected text. The text itself is not typed again, so its links, mentions
 * and bold words stay.
 */

import {
	ElementApi,
	type Path,
	PathApi,
	type Point,
	RangeApi,
	type SlateEditor,
} from "platejs";

/** Where a tag goes: in a text, or as a text of its own beside a link. */
type Place = Path | Point;

/** `point`, or the place just outside the link or mention it is in. */
function outsideInline(
	editor: SlateEditor,
	point: Point,
	side: "after" | "before"
): Place {
	const inline = editor.api.above({
		at: point,
		match: (node) => ElementApi.isElement(node) && editor.api.isInline(node),
	});
	if (!inline) {
		return point;
	}
	const [, path] = inline;
	return side === "after" ? PathApi.next(path) : path;
}

/** The selected part of each paragraph: a tag cannot span two of them. */
function selectedParts(editor: SlateEditor): { end: Place; start: Place }[] {
	if (!editor.selection || editor.api.isCollapsed()) {
		return [];
	}
	const at = editor.api.unhangRange(editor.selection);
	return editor.api.blocks({ at, mode: "lowest" }).flatMap(([, path]) => {
		const anchor = editor.api.start(path);
		const focus = editor.api.end(path);
		const part =
			anchor && focus ? RangeApi.intersection(at, { anchor, focus }) : null;
		if (!part || RangeApi.isCollapsed(part)) {
			return [];
		}
		const [start, end] = RangeApi.edges(part);
		return [
			{
				end: outsideInline(editor, end, "after"),
				start: outsideInline(editor, start, "before"),
			},
		];
	});
}

/** `before` and `after` around the selection, or around `fallback`. */
export function wrapSelection(
	editor: SlateEditor,
	before: string,
	after: string,
	fallback: string
): void {
	const parts = selectedParts(editor).reverse();
	if (parts.length === 0) {
		editor.tf.insertText(`${before}${fallback}${after}`);
		return;
	}
	editor.tf.withoutNormalizing(() => {
		// From the end, so the places before it stay where they are. Typing goes
		// on after the last tag.
		for (const [index, { end, start }] of parts.entries()) {
			editor.tf.insertNodes({ text: after }, { at: end, select: index === 0 });
			editor.tf.insertNodes({ text: before }, { at: start });
		}
	});
}
