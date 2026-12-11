/**
 * One renderer for the text of feed posts, feed comments and wall comments,
 * old and new, used by every surface that shows it (feed, profile timeline,
 * post page, wall, notifications, RSS, search).
 *
 * New posts are plain Markdown (`renderContentMarkdown`) and stay exactly as
 * they render today. Posts imported from the legacy site (`legacyId` set)
 * render the way titan.tf showed them: slash escapes undone (until the fix
 * script rewrote the row), then the rich-text dialect the old site used
 * ([center], [spoiler], [color: x], [video]) on top of Markdown. A legacy
 * post that is nothing but one heading line renders as bold text at body
 * size instead of a page-sized heading.
 */
import type { LegacyTextDoc } from "@hype/db/lib/legacy-content";
import {
	isLegacyDoc,
	legacyAwareText,
	maskSpoilers,
} from "@hype/db/lib/legacy-content";
import { excerpt, htmlExcerpt } from "../../lib/sanitize";
import {
	expandLegacyTokensSync,
	renderContentMarkdown,
	renderRichTextSync,
} from "../core/format";

/** Line breaks and block ends, which read as a space in plain text. */
const BREAK_RE = /<br\s*\/?>|<\/(?:p|h[1-6]|li|div|blockquote|pre)>/giu;

/** The whole output is one heading element (group 1 = its inner HTML). */
const LONE_HEADING_RE = /^<h(?<level>[1-6])[^>]*>(?<content>[\s\S]*)<\/h\1>$/u;

/** A legacy post that is only a heading: bold body text, not a banner. */
export function demoteLoneHeading(html: string): string {
	const match = LONE_HEADING_RE.exec(html.trim());
	if (!match || match[2]?.includes("</h")) {
		return html;
	}
	return `<p><strong>${match[2]}</strong></p>`;
}

/** Clean text of the document (what the API returns as `message`). */
export const contentText = (doc: LegacyTextDoc): string => legacyAwareText(doc);

/**
 * Text for a plain-text line such as a notification: the clean text, with a
 * legacy post's spoilers masked (new posts show brackets as typed).
 */
export const contentPlainSource = (doc: LegacyTextDoc): string =>
	isLegacyDoc(doc) ? maskSpoilers(legacyAwareText(doc)) : legacyAwareText(doc);

/** Sanitized HTML of the document's text. */
export function renderContentHtml(doc: LegacyTextDoc): string {
	const text = legacyAwareText(doc);
	if (!text) {
		return "";
	}
	if (!isLegacyDoc(doc)) {
		return renderContentMarkdown(text);
	}
	return demoteLoneHeading(renderRichTextSync(expandLegacyTokensSync(text)));
}

/** Plain-text preview (RSS, search, notifications): spoilers stay hidden. */
export function contentExcerpt(doc: LegacyTextDoc, maxLength: number): string {
	const text = legacyAwareText(doc);
	if (!isLegacyDoc(doc)) {
		return excerpt(text, maxLength);
	}
	const html = renderRichTextSync(maskSpoilers(text)).replace(BREAK_RE, " ");
	return htmlExcerpt(html, maxLength);
}
