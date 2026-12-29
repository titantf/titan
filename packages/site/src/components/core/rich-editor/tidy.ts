/**
 * Editor content made ready for the Markdown writer: line breaks and spaces
 * that Markdown cannot hold where the editor has them. The text in the box
 * stays as it is.
 */

import {
	ElementApi,
	KEYS,
	type TElement,
	TextApi,
	type TText,
	type Value,
} from "platejs";

type Child = TElement | TText;

const END_BREAKS_RE = /\s*\n\s*$/u;
const LEAD_SPACE_RE = /^\s+/u;
const END_SPACE_RE = /\s+$/u;
const BREAK_SPACE_RE = /[ \t]*\n[ \t]*/gu;
/** Marks written as signs around the text, which must touch a letter. */
const SIGN_MARKS = [KEYS.bold, KEYS.italic, KEYS.strikethrough] as const;

const hasMark = (node: Child | undefined, mark: string): boolean =>
	Boolean(node && TextApi.isText(node) && node[mark]);

/**
 * A line break at the very end of a paragraph (Shift+Enter, then nothing).
 * The writer spells it `<br />`, and posts show HTML as text.
 */
function withoutEndBreaks(children: Child[]): Child[] {
	const last = children.at(-1);
	if (!(last && TextApi.isText(last) && END_BREAKS_RE.test(last.text))) {
		return children;
	}
	const text = last.text.replace(END_BREAKS_RE, "");
	const before = children.slice(0, -1);
	return text || before.length === 0
		? [...before, { ...last, text }]
		: withoutEndBreaks(before);
}

/** `text` with the marks of `leaf`, less the ones that end at `beside`. */
function edgeText(leaf: TText, beside: Child | undefined, text: string): TText {
	const ended = new Set<string>(
		SIGN_MARKS.filter((mark) => !hasMark(beside, mark))
	);
	const kept = Object.entries(leaf).filter(([key]) => !ended.has(key));
	return { ...Object.fromEntries(kept), text };
}

const marksEnd = (leaf: TText, beside: Child | undefined): boolean =>
	SIGN_MARKS.some((mark) => hasMark(leaf, mark) && !hasMark(beside, mark));

/**
 * Spaces at the edge of bold, italic or struck text, moved out of it:
 * `***word ***next` shows its stars, `***word*** next` does not.
 */
function withPlainEdges(children: Child[]): Child[] {
	return children.flatMap((child, index): Child[] => {
		const signed = SIGN_MARKS.some((mark) => hasMark(child, mark));
		if (!(TextApi.isText(child) && signed) || hasMark(child, KEYS.code)) {
			return [child];
		}
		const before = children[index - 1];
		const after = children[index + 1];
		const all = child.text.replace(BREAK_SPACE_RE, "\n");
		const lead = marksEnd(child, before)
			? (LEAD_SPACE_RE.exec(all)?.[0] ?? "")
			: "";
		const rest = all.slice(lead.length);
		const end = marksEnd(child, after)
			? (END_SPACE_RE.exec(rest)?.[0] ?? "")
			: "";
		const text = rest.slice(0, rest.length - end.length);
		return [
			...(lead ? [edgeText(child, before, lead)] : []),
			...(text ? [{ ...child, text }] : []),
			...(end ? [edgeText(child, after, end)] : []),
		];
	});
}

function tidyChildren(children: Child[]): Child[] {
	return children.map((child) => {
		if (!ElementApi.isElement(child) || child.type === KEYS.codeBlock) {
			return child;
		}
		const inner = tidyChildren(child.children);
		const tidy = withPlainEdges(
			child.type === KEYS.p ? withoutEndBreaks(inner) : inner
		);
		return { ...child, children: tidy.length > 0 ? tidy : [{ text: "" }] };
	});
}

/** Editor content as the Markdown writer can write it. */
export const tidyValue = (value: Value): Value => tidyChildren(value) as Value;
