// One reading of an item description for every page that shows one (#1257).
// Descriptions can hold real line breaks (the staff editor's textarea, a
// workshop submission) or, in legacy rows, a written backslash-n. Pages show
// the breaks (`ITEM_DESCRIPTION_CLASS`); meta tags and JSON-LD take one line.
import { plainText } from "@hype/contracts/colour-codes";

/**
 * Classes of a block that shows a description: its line breaks kept, runs of
 * spaces folded, and a long word or link wrapped instead of widening a phone.
 */
export const ITEM_DESCRIPTION_CLASS = "whitespace-pre-line break-words";

const ESCAPED_BREAK = /\\r\\n|\\n/g;
const ESCAPED_CR = /\\r/g;
const CARRIAGE_RETURN = /\r\n?/g;
const LINE_END_SPACE = /[ \t]+\n/g;
const BLANK_LINES = /\n{3,}/g;
const WHITESPACE = /\s+/g;

/**
 * The description as players read it, line breaks kept: written `\n` become
 * real breaks, Windows breaks become `\n`, and at most one blank line stands
 * between paragraphs. "" for none.
 */
export function itemDescriptionText(text: string | null | undefined): string {
	return (text ?? "")
		.replace(ESCAPED_BREAK, "\n")
		.replace(ESCAPED_CR, "")
		.replace(CARRIAGE_RETURN, "\n")
		.replace(LINE_END_SPACE, "\n")
		.replace(BLANK_LINES, "\n\n")
		.trim();
}

/**
 * The description on one line, for a meta description, an OG card or JSON-LD:
 * colour codes out, every line break and run of spaces one space.
 */
export function itemDescriptionLine(text: string | null | undefined): string {
	return plainText(itemDescriptionText(text)).replace(WHITESPACE, " ").trim();
}
