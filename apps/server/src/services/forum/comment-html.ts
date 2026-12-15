// Memoised HTML of forum comments: renderForumMarkdown output kept for a short
// TTL under an entry and character budget. Used by comments.ts.
import type { ForumComment } from "@hype/db";
import { type RenderContext, renderForumMarkdown } from "./format";
import type { ObjectId } from "./mongo";

type CommentSource = Pick<ForumComment, "createdAt" | "message"> & {
	_id: ObjectId;
	/** Set on comments imported from the old site. */
	legacyId?: number | null;
};

/** Imported from the old site (its text uses the old markup). */
export const isLegacyComment = (c: { legacyId?: number | null }): boolean =>
	typeof c.legacyId === "number";

/** Rendered comment HTML is reused for this long… */
export const COMMENT_HTML_TTL_MS = 10 * 60_000;
/** …for at most this many comments… */
export const COMMENT_HTML_MAX_ENTRIES = 5000;
/** …holding at most this many HTML characters in total (about 8 MB). */
export const COMMENT_HTML_MAX_CHARS = 4_000_000;
/** A single rendering longer than this is never cached. */
const COMMENT_HTML_MAX_ENTRY_CHARS = 40_000;

interface RenderedComment {
	expires: number;
	html: string;
}

const renderedComments = new Map<string, RenderedComment>();
let renderedChars = 0;

/** Cached rendered comments (tests). */
export const commentHtmlCacheSize = () => renderedComments.size;

export function clearCommentHtmlCache(): void {
	renderedComments.clear();
	renderedChars = 0;
}

function forgetRendered(key: string): void {
	const entry = renderedComments.get(key);
	if (entry) {
		renderedChars -= entry.html.length;
		renderedComments.delete(key);
	}
}

/**
 * `renderForumMarkdown` output of one comment, memoised. Comments cannot be
 * edited (only created and soft-deleted) and have no edit timestamp, so the
 * id plus the creation time and message length identify the source text.
 * Mentions and emotes resolved through `ctx` show their changes after the
 * TTL. The cached value is the output of the unchanged render and sanitise
 * pipeline.
 */
export function renderCommentHtml(
	c: CommentSource,
	ctx: RenderContext,
	now = Date.now()
): string {
	const key = `${String(c._id)}:${new Date(c.createdAt).getTime()}:${c.message.length}`;
	const hit = renderedComments.get(key);
	if (hit && hit.expires > now) {
		return hit.html;
	}
	const html = renderForumMarkdown(c.message, ctx, {
		legacy: isLegacyComment(c),
	});
	forgetRendered(key);
	if (html.length > COMMENT_HTML_MAX_ENTRY_CHARS) {
		return html;
	}
	// Map keeps insertion order: drop the oldest entries until there is room.
	for (const oldest of renderedComments.keys()) {
		if (
			renderedComments.size < COMMENT_HTML_MAX_ENTRIES &&
			renderedChars + html.length <= COMMENT_HTML_MAX_CHARS
		) {
			break;
		}
		forgetRendered(oldest);
	}
	renderedComments.set(key, { expires: now + COMMENT_HTML_TTL_MS, html });
	renderedChars += html.length;
	return html;
}
