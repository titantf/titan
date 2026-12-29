import type { Route } from "next";
import type { FeedPost } from "./types";

/** The page of one activity post. */
export const postHref = (id: string) => `/activity/${id}` as Route;

/** Where the comments of `post` are: its page, or the one it stands for. */
export const threadHref = ({ id, page }: Pick<FeedPost, "id" | "page">) =>
	(page ? page.href : `/activity/${id}`) as Route;

/**
 * The page of one comment or reply (#1416): it is the main post there. The
 * anchor puts it at the top of the screen, with what it answers above it.
 */
export const commentHref = (id: string) =>
	`/activity/reply/${id}#comment-${id}` as Route;

/** Is `path` the page of a post or of one of its comments? */
export const isPostPage = (path: string | null): boolean =>
	path?.startsWith("/activity/") ?? false;

/** Anchor of the comments section on a post's own page (outside the
 * comments chunk, so the card can jump to it without loading the thread). */
export const POST_COMMENTS_ID = "post-comments";
