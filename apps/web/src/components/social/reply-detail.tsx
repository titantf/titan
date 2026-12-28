"use client";

import { cn } from "@hype/ui/lib/utils";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CommentItem } from "@/components/social/comment-item";
import {
	type CommentsData,
	commentsQuery,
	readListsAgain,
} from "@/components/social/comment-query";
import { RemovedRow } from "@/components/social/comment-rows";
import { countReplies } from "@/components/social/comment-threads";
import { Comments } from "@/components/social/comments";
import {
	ReplyBar,
	useReplyOrder,
} from "@/components/social/insights/reply-bar";
import { useOwnLikes } from "@/components/social/like-cache";
import { goToPageComments } from "@/components/social/page-comments";
import { PostCard } from "@/components/social/post-card";
import {
	commentHref,
	POST_COMMENTS_ID,
	threadHref,
} from "@/components/social/post-href";
import { POST_BLEED } from "@/components/social/post-inset";
import { replyGate } from "@/components/social/reply-gate";
import type { FeedComment, ReplyThread } from "@/components/social/types";
import { useMe } from "@/hooks/use-me";
import { useStartAt } from "./use-start-at";
import "@/announce.css";

/** What the comment is about when that is no post: a link to its page (#1636). */
const PageSubject = ({ href, title }: { href: Route; title: string }) => (
	<p className="px-4 pb-2 text-muted-foreground text-sm">
		Comment on{" "}
		<Link className="font-semibold text-foreground hover:underline" href={href}>
			{title}
		</Link>
	</p>
);

/**
 * A comment or reply on its own page (#1416): it is the main post, what it
 * answers is above it and its replies are below.
 */
export function ReplyDetail({ data: sent }: { data: ReplyThread }) {
	const data = useOwnLikes(sent);
	const { ancestors, following, nextCursor, post, replies, rules } = data;
	const router = useRouter();
	const queryClient = useQueryClient();
	const me = useMe();
	const [comment, setComment] = useState(data.comment);
	const [above, setAbove] = useState(ancestors);
	const [postCount, setPostCount] = useState(post.commentCount);
	const initialData: CommentsData = {
		following,
		items: replies,
		nextCursor,
		rules,
	};
	// The same query as the replies under it: one request.
	const below = useQuery({
		...commentsQuery(post.id, comment.id),
		initialData,
	});
	const replyOrder = useReplyOrder(post.id, comment.id);
	const patch = post.kind === "patch";
	const gate = replyGate(below.data.rules, Boolean(me.data), patch);
	const viewerId = me.data?.user.id;
	const row = {
		canReply: gate.canReply && post.deleted === 0,
		layout: "page",
		postAuthor: post.author,
		viewerIsPostAuthor: post.author !== null && viewerId === post.author.id,
	} as const;
	useStartAt(comment.id);

	const openAbove = (c: FeedComment) => router.push(commentHref(c.id));
	const changed = () => readListsAgain(queryClient, post.id);
	const removedAbove = (id: string) => {
		setAbove((rows) => rows.map((a) => (a.id === id ? { id } : a)));
		changed();
	};
	return (
		<div className={cn(POST_BLEED, "space-y-4")}>
			<div>
				{post.page ? (
					<PageSubject href={threadHref(post)} title={post.page.title} />
				) : (
					<PostCard
						className="hover:bg-transparent"
						onDeleted={() => router.refresh()}
						pageComments={{
							count: postCount,
							onOpen: () =>
								router.push(`${threadHref(post)}#${POST_COMMENTS_ID}` as Route),
						}}
						post={post}
						threaded
					/>
				)}
				<ul>
					{above.map(({ comment: c, id }) =>
						c ? (
							<CommentItem
								{...row}
								comment={c}
								key={id}
								onDeleted={() => removedAbove(id)}
								onEdited={(edited) => {
									setAbove((rows) =>
										rows.map((a) =>
											a.id === id ? { comment: { ...c, ...edited }, id } : a
										)
									);
									changed();
								}}
								onReply={openAbove}
								threaded
							/>
						) : (
							<RemovedRow key={id} />
						)
					)}
					<CommentItem
						{...row}
						comment={{
							...comment,
							commentCount: countReplies(below.data.items).get(comment.id) ?? 0,
						}}
						main
						onDeleted={() => {
							changed();
							router.replace(threadHref(post));
						}}
						onEdited={(edited) => {
							setComment((c) => ({ ...c, ...edited }));
							changed();
						}}
						onReply={goToPageComments}
					/>
				</ul>
			</div>
			{post.deleted === 0 ? (
				<>
					{below.data.items.length > 1 ? <ReplyBar order={replyOrder} /> : null}
					<Comments
						arrange={replyOrder.arrange}
						closed={patch}
						focus={comment}
						layout="page"
						onCountChange={(d) => setPostCount((n) => Math.max(0, n + d))}
						postAuthor={post.author}
						postId={post.id}
					/>
				</>
			) : null}
		</div>
	);
}
