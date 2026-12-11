import type { Route } from "next";

/** The page of one activity post. */
export const postHref = (id: string) => `/activity/${id}` as Route;

/** Anchor of the comments section on a post's own page (outside the
 * comments chunk, so the card can jump to it without loading the thread). */
export const POST_COMMENTS_ID = "post-comments";
