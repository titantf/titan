import type { ForumReplySort } from "@hype/contracts/forum";
import type { CommentItem } from "./types";

/** One page of top-level comments (GET /api/forum/threads/:id/comments). */
export interface CommentsData {
	items: CommentItem[];
	/** First page only: the thread's newest reply, at any depth (#1237). */
	latestId?: string | null;
	nextCursor?: string | null;
	total: number;
}

export const commentsKey = (threadId: string) =>
	["forum", "thread", threadId, "comments"] as const;

/** The thread's list in one order; `commentsKey` covers them all. */
export const commentListKey = (threadId: string, sort: ForumReplySort) =>
	[...commentsKey(threadId), "list", sort] as const;

export const commentsUrl = (threadId: string) =>
	`/api/forum/threads/${threadId}/comments`;
