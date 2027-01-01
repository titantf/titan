"use client";

import { useEffect } from "react";
import { CommentItem } from "@/components/social/comment-item";
import { CommentThreads } from "@/components/social/comment-list";
import { keepPlace } from "@/components/social/comment-place";
import {
	countReplies,
	groupThreads,
} from "@/components/social/comment-threads";
import type { FeedComment } from "@/components/social/types";
import { useLinkedComment } from "@/components/social/use-linked-comment";
import { scrollBehavior } from "@/lib/a11y";
import { type ReplyActs, replyExtras } from "./reply-extras";
import { replyAuthor, replySource } from "./reply-source";
import type { ForumAuthor } from "./types";
import type { ThreadReplies } from "./use-thread-replies";

/** What a thread says about its replies: author, answer (#529, #1238), archived. */
export interface ReplyMarks {
	/** The reply marked as the answer. */
	answerId: string | null;
	/** Read-only (#451): its replies take no more likes. */
	archived: boolean;
	author: ForumAuthor;
	/** Marks a reply as the answer (null: none); absent: the viewer may not. */
	onAnswer?: (id: string | null) => void;
	/** The viewer wrote the thread: their own like shows at once. */
	viewerIsAuthor: boolean;
}

/** What every reply of a thread is drawn with, as a comment of a post. */
export const replyRow = (
	threadId: string,
	marks: ReplyMarks,
	canReply: boolean
) =>
	({
		canReply,
		layout: "page",
		likesClosed: marks.archived,
		postAuthor: replyAuthor(marks.author),
		showLevel: "read",
		source: replySource(threadId),
		viewerIsPostAuthor: marks.viewerIsAuthor,
	}) as const;

/** A thread's replies, or the ones under one reply: drawn as comments (#224). */
export function ReplyList({
	canReact,
	canReply,
	items,
	jump = null,
	listId,
	marks,
	replies,
	threadId,
}: {
	/** False too where the author turned reactions off (#6345). */
	canReact: boolean;
	canReply: boolean;
	items: FeedComment[];
	/** A loaded reply to show and scroll to; a new object goes there again. */
	jump?: { id: string } | null;
	/** The thread, or the reply whose page this is. */
	listId: string;
	marks: ReplyMarks;
	replies: ThreadReplies;
	threadId: string;
}) {
	const opened = useLinkedComment(listId, "page", items);
	const linked = jump ? `comment-${jump.id}` : opened.linked;
	const marked = jump ? linked : opened.marked;
	useEffect(() => {
		if (jump) {
			document
				.querySelector(`#comment-${jump.id}`)
				?.scrollIntoView({ behavior: scrollBehavior(), block: "center" });
		}
	}, [jump]);
	const shared = replyRow(threadId, marks, canReply);
	const acts: ReplyActs = {
		onQuote: canReply ? replies.quote : undefined,
		onReact: canReact ? replies.react : undefined,
	};
	const counts = countReplies(items);
	const keep = (c: FeedComment) =>
		keepPlace({ commentId: c.id, postId: listId });
	return (
		<CommentThreads
			authorId={marks.author.id}
			layout="page"
			linked={linked}
			mine={replies.mine}
			onOpen={keep}
			row={(c, threaded) => (
				<CommentItem
					{...shared}
					{...replyExtras(c, marks, acts)}
					comment={{ ...c, commentCount: counts.get(c.id) ?? 0 }}
					key={c.id}
					marked={marked === `comment-${c.id}`}
					onDeleted={() => replies.onDeleted(c.id)}
					onEdited={replies.onEdited}
					onOpen={keep}
					onReply={replies.startReply}
					threaded={threaded}
				/>
			)}
			source={shared.source}
			threads={groupThreads(items)}
		/>
	);
}
