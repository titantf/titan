// The page of one forum reply (#224), read on the server.
import { cache } from "react";
import { replyView } from "@/components/forum/reply-view";
import type { ForumCommentList, ThreadDetail } from "@/components/forum/types";
import { apiGetOrNull } from "@/lib/api";

const OBJECT_ID_RE = /^[a-f0-9]{24}$/;

/**
 * The thread with one of its replies: what that answers and what is under it.
 * Null without the thread; `reply` is null when only the reply is gone.
 */
export const loadForumReply = cache(async (threadId: string, id: string) => {
	if (!(OBJECT_ID_RE.test(threadId) && OBJECT_ID_RE.test(id))) {
		return null;
	}
	const path = `/api/forum/threads/${threadId}`;
	const [detail, comments] = await Promise.all([
		apiGetOrNull<ThreadDetail>(path),
		apiGetOrNull<ForumCommentList>(`${path}/comments`, { focus: id }),
	]);
	if (!detail) {
		return null;
	}
	const main = comments && replyView(comments.items, id)?.main;
	return { detail, reply: main ? { comments, main } : null };
});
