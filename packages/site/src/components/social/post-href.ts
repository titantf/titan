import type { Route } from "next";

/** The page of one activity post. */
export const postHref = (id: string) => `/activity/${id}` as Route;

/**
 * The page of one comment or reply (#1416): it is the main post there. The
 * anchor puts it at the top of the screen, with what it answers above it.
 */
export const commentHref = (id: string) =>
	`/activity/reply/${id}#comment-${id}` as Route;

/** Anchor of the comments section on a post's own page (outside the
 * comments chunk, so the card can jump to it without loading the thread). */
export const POST_COMMENTS_ID = "post-comments";
