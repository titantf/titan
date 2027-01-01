"use client";

import { FORUM_REPLY_SORTS } from "@hype/contracts/forum";
import { withReaction } from "@hype/contracts/reaction-state";
import { instantView } from "@/lib/instant-save";
import {
	type CommentsData,
	commentListKey,
	commentsKey,
} from "./comments-query";
import {
	type CommentPages,
	changeReply,
	changeReplyPages,
	type ReplyReaction,
} from "./reply-reaction";
import type { ReactionGroup, ToggleReactionResponse } from "./types";
import { useReaction } from "./use-reaction";

/** The viewer's reactions on the replies of a thread (#1235). */
export function useReplyReactions({
	focusId,
	onSaved,
	refresh,
	threadId,
}: {
	/** The reply whose own page this is. */
	focusId?: string;
	onSaved: (id: string, reactions: ReactionGroup[]) => void;
	refresh: () => void;
	threadId: string;
}) {
	return useReaction<ReplyReaction>({
		address: ({ id }) => `/api/forum/comments/${id}`,
		onSaved: ({ reactions }, { id }) => onSaved(id, reactions),
		refresh,
		// Not under the thread's own key: its saves would wait for these too.
		scope: ["forum", "reply-reactions", threadId],
		views: [
			// The list in every order it was read in, and the reply's own page.
			...FORUM_REPLY_SORTS.map((sort) =>
				instantView<CommentPages, ReplyReaction, ToggleReactionResponse>({
					queryKey: commentListKey(threadId, sort),
					saved: (data, { id }, { reactions }) =>
						changeReplyPages(data, id, () => reactions),
					show: (data, reaction) =>
						changeReplyPages(data, reaction.id, (groups) =>
							withReaction(groups, reaction)
						),
				})
			),
			...(focusId
				? [
						instantView<CommentsData, ReplyReaction, ToggleReactionResponse>({
							queryKey: [...commentsKey(threadId), focusId],
							saved: (data, { id }, { reactions }) =>
								changeReply(data, id, () => reactions),
							show: (data, reaction) =>
								changeReply(data, reaction.id, (groups) =>
									withReaction(groups, reaction)
								),
						}),
					]
				: []),
		],
	});
}
