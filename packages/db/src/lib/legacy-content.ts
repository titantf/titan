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
const SPOILER_RE = /\[spoiler\](?<content>[\s\S]+?)\[\/spoiler\]/giu;

/** A document whose `message` may hold raw legacy text. */
export interface LegacyTextDoc {
	legacyId?: unknown;
	/** Set once the stored text was unescaped (fix script or an edit). */
	legacyTextFixedAt?: Date | null;
	message?: string | null;
}

/** Whether the row was imported from the legacy site (`legacyId` set). */
export const isLegacyDoc = (doc: LegacyTextDoc): boolean =>
	doc.legacyId !== undefined && doc.legacyId !== null;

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

/** The clean text of a post or comment, legacy or new. */
export function legacyAwareText(doc: LegacyTextDoc): string {
	const text = doc.message ?? "";
	return hasRawLegacyText(doc) ? fixLegacyText(text) : text;
}

/** Replace every `[spoiler]` with `mask`, for plain-text previews. */
export const maskSpoilers = (text: string, mask = "(spoiler)"): string =>
	text.replace(SPOILER_RE, mask);
