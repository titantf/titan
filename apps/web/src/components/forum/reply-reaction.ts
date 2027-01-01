/*
 * The viewer's reaction on a reply (#1235), drawn on the loaded replies of a
 * thread before the save ends. Plain functions (unit-tested).
 */

import type { OwnReaction } from "@hype/contracts/reaction-state";
import type { InfiniteData } from "@tanstack/react-query";
import type { CommentsData } from "./comments-query";
import type { CommentItem, ReactionGroup } from "./types";

export interface ReplyReaction extends OwnReaction {
	/** The reply. */
	id: string;
}

export type CommentPages = InfiniteData<CommentsData, string | undefined>;

type Change = (reactions: ReactionGroup[]) => ReactionGroup[];

/** The replies with the reactions of one of them changed, at any depth. */
function changeIn(
	items: CommentItem[],
	id: string,
	change: Change
): CommentItem[] {
	return items.map((item) => {
		if (item.id === id) {
			return { ...item, reactions: change(item.reactions ?? []) };
		}
		return item.replies.some((reply) => reply.id === id)
			? { ...item, replies: changeIn(item.replies, id, change) }
			: item;
	});
}

/** One page of a thread's replies, or what the page of one reply shows. */
export const changeReply = (
	data: CommentsData,
	id: string,
	change: Change
): CommentsData => ({ ...data, items: changeIn(data.items, id, change) });

/** All loaded pages of a thread's replies. */
export const changeReplyPages = (
	data: CommentPages,
	id: string,
	change: Change
): CommentPages => ({
	...data,
	pages: data.pages.map((page) => changeReply(page, id, change)),
});
