/**
 * Text of feed posts, comments and wall comments imported from the legacy
 * PHP site. They were imported raw, still slash-escaped (./legacy-text.ts).
 * `scripts/fix-legacy-post-text.ts` (apps/server) rewrites them once and
 * stamps `legacyTextFixedAt`; until then the API unescapes them on the fly.
 */
import { unescapeLegacy } from "./legacy-text";

/** The host hint of `[video=youtube]`, which the old embed code ignored. */
const VIDEO_HINT_RE = /\[video=[\w.-]*\]/giu;

/** `[spoiler]…[/spoiler]`, shortest match (same pairing as the renderer). */
const SPOILER_RE = /\[spoiler\]([\s\S]+?)\[\/spoiler\]/giu;

/** A document whose `message` may hold raw legacy text. */
export interface LegacyTextDoc {
	/** The same mark on a reply that was a legacy comment (#1416). */
	legacyCommentId?: unknown;
	legacyId?: unknown;
	/** Set once the stored text was unescaped (fix script or an edit). */
	legacyTextFixedAt?: Date | null;
	/** The same mark on a post that was a legacy guestbook entry (#1552). */
	legacyWallId?: unknown;
	message?: string | null;
}

/** Whether the row was imported from the legacy site (a legacy id is set). */
export const isLegacyDoc = (doc: LegacyTextDoc): boolean =>
	(doc.legacyId ?? doc.legacyCommentId ?? doc.legacyWallId ?? null) !== null;

/** Whether the stored `message` is still the raw, slash-escaped import. */
export const hasRawLegacyText = (doc: LegacyTextDoc): boolean =>
	isLegacyDoc(doc) && !doc.legacyTextFixedAt;

/**
 * Raw legacy text as clean Markdown in the site's rich-text dialect: real
 * line breaks, quotes without backslashes, `[video=host]` as `[video]`. The
 * legacy tags the old site rendered ([center], [spoiler], [color: x],
 * [video]) are kept: the rich-text renderer draws them.
 */
export const fixLegacyText = (raw: string): string =>
	(unescapeLegacy(raw) as string).replace(VIDEO_HINT_RE, "[video]");

/** Code spans and fenced blocks (the odd parts of a split), kept as written. */
const CODE_SPLIT_RE = /(```[\s\S]*?```|`[^`\n]*`)/u;

/**
 * Slash escapes a row still holds after its one unescape (the old site
 * escaped some rows twice): `\n`, `\r\n` and `\r` (group 1) or an escaped
 * quote (group 2). A backslash inside a Windows path (`C:\new`) is part of
 * the path, not an escape.
 */
const LEFTOVER_ESCAPE_RE =
	/(?<![A-Za-z]:(?:[^\s\\]*\\)*[^\s\\]*)\\(r\\n|n|r)|\\(["'])/gu;

/** HTML entities the old site stored for quotes, `&`, `<` and `>`. */
const ENTITY_RE = /&(quot|apos|amp|lt|gt|#0*39|#0*34);/giu;
const ENTITIES: Record<string, string> = {
	amp: "&",
	apos: "'",
	gt: ">",
	lt: "<",
	quot: '"',
};

const decodeEntity = (_: string, name: string): string => {
	const key = name.toLowerCase();
	if (key.startsWith("#")) {
		return Number(key.slice(1)) === 39 ? "'" : '"';
	}
	return ENTITIES[key] ?? "";
};

/**
 * Leftovers of the old site's storage in unescaped legacy text: escapes it
 * applied twice and the HTML entities it stored for quotes and brackets
 * (`&quot;`, `&#039;`, `&gt;`). Entities are decoded once, so `&amp;quot;`
 * reads `&quot;`; raw HTML that decoding brings back is still escaped by the
 * renderers. Escapes inside code are kept.
 */
export const cleanLegacyText = (text: string): string =>
	text
		.split(CODE_SPLIT_RE)
		.map((part, i) =>
			i % 2 === 1
				? part
				: part.replace(
						LEFTOVER_ESCAPE_RE,
						(_, esc: string | undefined, quote: string | undefined) =>
							quote ?? (esc === "r" ? "" : "\n")
					)
		)
		.join("")
		.replace(ENTITY_RE, decodeEntity);

/**
 * The clean text of a post or comment, legacy or new. Legacy text is
 * unescaped (until the fix script rewrote the row) and cleaned of the old
 * site's leftovers; new text is returned exactly as written.
 */
export function legacyAwareText(doc: LegacyTextDoc): string {
	const text = doc.message ?? "";
	if (!isLegacyDoc(doc)) {
		return text;
	}
	return cleanLegacyText(hasRawLegacyText(doc) ? fixLegacyText(text) : text);
}

/** Replace every `[spoiler]` with `mask`, for plain-text previews. */
export const maskSpoilers = (text: string, mask = "(spoiler)"): string =>
	text.replace(SPOILER_RE, mask);
