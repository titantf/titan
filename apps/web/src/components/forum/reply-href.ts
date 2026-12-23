import type { Route } from "next";

export const threadPath = (threadId: string) =>
	`/forum/thread/${threadId}` as Route;

/**
 * The page of one reply in a thread (#224): it is the main post there. The
 * anchor puts it at the top of the screen, with what it answers above it.
 */
export const replyHref = (threadId: string, id: string) =>
	`${threadPath(threadId)}/reply/${id}#comment-${id}` as Route;
