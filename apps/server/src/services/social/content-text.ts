/**
 * One renderer for the text of feed posts, feed comments and wall comments,
 * old and new, used by every surface that shows it (feed, profile timeline,
 * post page, wall, notifications, RSS, search).
 *
 * New posts are plain Markdown (`renderContentMarkdown`) and stay exactly as
 * they render today. Posts imported from the legacy site (`legacyId` set)
 * render the way titan.tf showed them: slash escapes undone (until the fix
 * script rewrote the row) along with leftover `\n` / `\"` and HTML entities,
 * the old tags paired and spelled the way the renderer reads them
 * (core/legacy-markup.ts: [quote], [spoiler=Title], [color=red] …), @mentions
 * of old names linked to the player (core/legacy-mentions.ts), codes of emotes
 * that are gone as an emoji or a name (core/legacy-emotes.ts), then the
 * rich-text dialect the old site used ([center], [spoiler], [color: x],
 * [video], :emotes:) on top of Markdown. A legacy post that is nothing but one
 * heading line renders as bold text at body size instead of a page-sized
 * heading.
 *
 * Mentions need a lookup: callers load a `ContentRenderContext` for a page of
 * documents once (`loadContentRenderContext`) and pass it to each render.
 */
import { htmlToPlainText } from "@hype/contracts/html-text";
import {
	isLegacyDoc,
	type LegacyTextDoc,
	legacyAwareText,
	maskSpoilers,
} from "@hype/db/lib/legacy-content";
import { excerpt, htmlExcerpt } from "../../lib/sanitize";
import {
	ensureEmoteCache,
	expandLegacyTokensSync,
	hasEmoteImage,
	renderContentMarkdown,
	renderRichTextSync,
} from "../core/format";
import { replaceGoneEmotes } from "../core/legacy-emotes";
import { normalizeLegacyMarkup } from "../core/legacy-markup";
import {
	type LegacyMentions,
	linkLegacyMentions,
	NO_LEGACY_MENTIONS,
	resolveLegacyMentions,
} from "../core/legacy-mentions";

/** Lookups a page of documents shares while rendering. */
export interface ContentRenderContext {
	mentions: LegacyMentions;
}

export const EMPTY_CONTENT_CONTEXT: ContentRenderContext = {
	mentions: NO_LEGACY_MENTIONS,
};

/**
 * Load what rendering these documents needs: the players their legacy
 * @mentions name and the emote table. New posts need nothing.
 */
export async function loadContentRenderContext(
	docs: readonly LegacyTextDoc[]
): Promise<ContentRenderContext> {
	const texts = docs.filter(isLegacyDoc).map(legacyAwareText);
	if (texts.length === 0) {
		return EMPTY_CONTENT_CONTEXT;
	}
	const [mentions] = await Promise.all([
		resolveLegacyMentions(texts),
		ensureEmoteCache(),
	]);
	return { mentions };
}

const profileHref = (steamId: string) => `/u/${steamId}`;

/** Line breaks and block ends, which read as a space in plain text. */
const BREAK_RE = /<br\s*\/?>|<\/(?:p|h[1-6]|li|div|blockquote|pre)>/giu;

/** The whole output is one heading element (group 1 = its inner HTML). */
const LONE_HEADING_RE = /^<h([1-6])[^>]*>([\s\S]*)<\/h\1>$/u;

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
	isLegacyDoc(doc)
		? maskSpoilers(normalizeLegacyMarkup(legacyAwareText(doc), "rich"))
		: legacyAwareText(doc);

/** A legacy post's Markdown: tags and emotes repaired, mentions linked. */
const legacySource = (text: string, context: ContentRenderContext): string =>
	linkLegacyMentions(
		replaceGoneEmotes(normalizeLegacyMarkup(text, "rich"), hasEmoteImage),
		context.mentions,
		profileHref
	);

/** Sanitized HTML of the document's text. */
export function renderContentHtml(
	doc: LegacyTextDoc,
	context: ContentRenderContext = EMPTY_CONTENT_CONTEXT
): string {
	const text = legacyAwareText(doc);
	if (!text) {
		return "";
	}
	if (!isLegacyDoc(doc)) {
		return renderContentMarkdown(text);
	}
	return demoteLoneHeading(
		renderRichTextSync(expandLegacyTokensSync(legacySource(text, context)))
	);
}

/**
 * Plain-text preview for an HTML sink (RSS): spoilers stay hidden and `<`,
 * `>` and `&` stay escaped.
 */
export function contentExcerpt(
	doc: LegacyTextDoc,
	maxLength: number,
	context: ContentRenderContext = EMPTY_CONTENT_CONTEXT
): string {
	const text = legacyAwareText(doc);
	if (!isLegacyDoc(doc)) {
		return excerpt(text, maxLength);
	}
	const html = renderRichTextSync(
		expandLegacyTokensSync(maskSpoilers(legacySource(text, context)))
	).replace(BREAK_RE, " ");
	return htmlExcerpt(html, maxLength);
}

/**
 * One line of plain text for a place that shows text as it is (a search
 * result's title): no markup, no entities, spoilers hidden.
 */
export function contentPreview(
	doc: LegacyTextDoc,
	maxLength: number,
	context: ContentRenderContext = EMPTY_CONTENT_CONTEXT
): string {
	const text = htmlToPlainText(renderContentHtml(doc, context));
	return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}
