// The one-line summary of a Markdown record (hype blog posts, patch notes,
// events, calendar posts and the old site's posts). Headings are left out
// (they say little on a card), and each line or list item that does not end
// a sentence gets a full stop, so "- Faster loadouts / - New maps" reads
// "Faster loadouts. New maps." and not "Faster loadouts New maps".
import { excerpt, previewSource } from "../../lib/sanitize";
import { clip } from "./bbcode/convert";

/** A heading, also an empty one ("####" whose text was in a [center] tag). */
const HEADING_LINE_RE = /^ {0,3}#{1,6}(?:\s.*)?$/;
/** A divider line ("---", "***", "___"), or the underline of a heading. */
const RULE_LINE_RE = /^(?:[-*_=]\s*){3,}$/;
const LIST_MARK_RE = /^(?:[-*+]|\d{1,3}[.)])\s+/;
const SENTENCE_END_RE = /[.!?:;…)"'”]$/;
/** An emote as text (":success:"): plain text cannot draw it. */
const EMOTE_CODE_RE = /(^|\s):[a-z][a-z0-9_]{1,31}:(?=\s|$)/gi;
/** Characters of Markdown read before the summary is cut. */
const READ_CHARS = 400;

function sentences(markdown: string): string {
	return markdown
		.split("\n")
		.map((line) => line.replace(EMOTE_CODE_RE, "$1").trim())
		.filter(
			(line) => line && !HEADING_LINE_RE.test(line) && !RULE_LINE_RE.test(line)
		)
		.map((line) => line.replace(LIST_MARK_RE, ""))
		.map((line) => (SENTENCE_END_RE.test(line) ? line : `${line}.`))
		.join("\n\n");
}

/** One line of plain text, or `fallback` when the record has no prose. */
export const markdownSummary = (
	markdown: string | null | undefined,
	fallback: string
): string =>
	clip(
		excerpt(sentences(previewSource(markdown ?? "")), READ_CHARS) || fallback
	);

const ESCAPED_BREAK_RE = /\\r\\n|\\n|\\r/g;
const ESCAPED_CHAR_RE = /\\(['"\\])/g;

/**
 * Text from the old site's events still carries its database escapes
 * ("Founder\'s Birthday", "soldier.\r\n\r\n(Image: ...)" with real
 * backslashes). Undo them: escaped line breaks become real ones and escaped
 * quotes plain quotes.
 */
export const unslash = (text: string): string =>
	text.replace(ESCAPED_BREAK_RE, "\n").replace(ESCAPED_CHAR_RE, "$1");
