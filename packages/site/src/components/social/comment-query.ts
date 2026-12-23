// The replies under a post, or under one comment on its own page (#1416). One
// query for the list, its sort bar and the counts, so they share a request.
import type { ReplyRules } from "@hype/contracts/social";
import { api } from "@/lib/api-client";
import type { FeedComment, ReplyThread } from "./types";

export const COMMENTS_KEY = ["social", "comments"] as const;

/** `id`: the post, or the comment whose page it is. */
export const commentsKey = (id: string) => [...COMMENTS_KEY, id] as const;

export interface CommentsData {
	/** Whom of the writers the viewer follows. */
	following?: string[];
	items: FeedComment[];
	/** Who may reply here and whether replies wait for approval (#788). */
	rules?: ReplyRules;
}

/** `focusId`: only what is below that comment. */
export const commentsQuery = (postId: string, focusId?: string) => ({
	queryFn: async (): Promise<CommentsData> => {
		if (!focusId) {
			return api.get<CommentsData>(`/api/social/posts/${postId}/comments`);
		}
		const { following, replies, rules } = await api.get<ReplyThread>(
			`/api/social/comments/${focusId}`
		);
		return { following, items: replies, rules };
	},
	queryKey: commentsKey(focusId ?? postId),
});
