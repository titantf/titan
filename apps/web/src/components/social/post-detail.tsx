"use client";

import { Alert, AlertDescription } from "@hype/ui/components/alert";
import { cn } from "@hype/ui/lib/utils";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ComposerRoot } from "@/components/composer/composer-root";
import { Comments } from "@/components/social/comments";
import {
	ReplyBar,
	useReplyOrder,
} from "@/components/social/insights/reply-bar";
import { useOwnLikes } from "@/components/social/like-cache";
import { PostCard, postHref } from "@/components/social/post-card";
import { useShownEdit } from "@/components/social/post-edits";
import { POST_BLEED } from "@/components/social/post-inset";
import type { FeedPost, PostDetailResponse } from "@/components/social/types";
import "@/announce.css";

/* The author and staff see a post's insights (#790, #1528): they load for
   them alone. */
const ViewsLink = dynamic(
	() =>
		import("@/components/social/insights/post-insights-card").then(
			(m) => m.ViewsLink
		),
	{ ssr: false }
);
const PostInsightsCard = dynamic(
	() =>
		import("@/components/social/insights/post-insights-card").then(
			(m) => m.PostInsightsCard
		),
	{ ssr: false }
);
const PostActivitySheet = dynamic(
	() =>
		import("@/components/social/insights/post-activity").then(
			(m) => m.PostActivitySheet
		),
	{ ssr: false }
);

/* Only for an address with ?edit=1. */
const EditPostDialog = dynamic(
	() =>
		import("@/components/social/edit-post-dialog").then(
			(m) => m.EditPostDialog
		),
	{ ssr: false }
);

/**
 * The post on its own page. The views link belongs to it: it sits
 * right under its action row, on the card's own padding (#1221).
 */
function PagePost({
	post,
	commentCount,
	insights,
}: {
	post: FeedPost;
	commentCount: number;
	insights: boolean;
}) {
	const router = useRouter();
	return (
		<div className={POST_BLEED}>
			<PostCard
				className="hover:bg-transparent"
				// Deleted: the page says so in its place, and takes no comments.
				onDeleted={() => router.refresh()}
				pageComments={{ count: commentCount }}
				post={post}
			/>
			{insights ? (
				<div className="flex items-center px-4 text-muted-foreground text-xs">
					<ViewsLink postId={post.id} />
				</div>
			) : null}
		</div>
	);
}

export function PostDetail({
	data,
	mode,
}: {
	data: PostDetailResponse;
	mode: "view" | "edit" | "source";
}) {
	const { onEdited, post } = useShownEdit(useOwnLikes(data.post));
	// An edit is a dialog over the post (#1574). It closes here and only the
	// address changes: a navigation to the post would open it again, in a window
	// over its own page, with the edit still open under it.
	const [editClosed, setEditClosed] = useState(false);
	const source = mode === "source";
	const [commentCount, setCommentCount] = useState(post.commentCount);
	const [activityOpen, setActivityOpen] = useState(false);
	const replyOrder = useReplyOrder(post.id);
	const canComment = post.deleted === 0;
	const insights = Boolean(data.insights) && !source;
	// Who did what stays the author's own (#790).
	const isAuthor = data.insights === "author" && !source;
	return (
		// One spacing scale (#1221): 16px between the post, the Insights, the
		// comments and the reply box, 24px between columns. The author and
		// staff see the Insights in a right column on wide screens and right
		// under the post, before the comments, on iPad and phones (#1156). The
		// reply box ends the post's column, not the page: beside long Insights it stays
		// right under the comments.
		<div
			className={cn(
				insights && "xl:grid xl:grid-cols-[minmax(0,1fr)_280px] xl:gap-x-6"
			)}
		>
			<div className="min-w-0">
				<ComposerRoot
					// Patch notes are an archive: their comments are closed.
					replyable={!source && canComment && post.kind !== "patch"}
					replyTo={post.author?.name}
				>
					<div className="space-y-4">
						<div className="space-y-3">
							{source ? (
								<Alert>
									<AlertDescription>
										Viewing the source of this post.{" "}
										<Link className="underline" href={postHref(post.id)}>
											Back to post
										</Link>
									</AlertDescription>
								</Alert>
							) : null}
							{source ? (
								<pre className="overflow-x-auto whitespace-pre-wrap rounded-lg bg-muted p-3 font-mono text-xs">
									{post.message}
								</pre>
							) : (
								<PagePost
									commentCount={commentCount}
									insights={insights}
									post={post}
								/>
							)}
						</div>
						{insights ? (
							<div className="xl:hidden">
								<PostInsightsCard own={isAuthor} postId={post.id} />
							</div>
						) : null}
						{!source && canComment ? (
							<div className={cn(POST_BLEED, "space-y-4")}>
								<ReplyBar
									onActivity={
										isAuthor ? () => setActivityOpen(true) : undefined
									}
									order={replyOrder}
								/>
								<Comments
									arrange={replyOrder.arrange}
									closed={post.kind === "patch"}
									count={post.commentCount}
									layout="page"
									onCountChange={(d) =>
										setCommentCount((n) => Math.max(0, n + d))
									}
									postAuthor={post.author}
									postId={post.id}
								/>
							</div>
						) : null}
					</div>
				</ComposerRoot>
			</div>
			{insights ? (
				<aside className="hidden min-w-0 xl:block">
					<PostInsightsCard own={isAuthor} postId={post.id} />
				</aside>
			) : null}
			{isAuthor ? (
				<PostActivitySheet
					onOpenChange={setActivityOpen}
					open={activityOpen}
					post={post}
				/>
			) : null}
			{mode === "edit" ? (
				<EditPostDialog
					onEdited={onEdited}
					onOpenChange={(open) => {
						if (!open) {
							setEditClosed(true);
							window.history.replaceState(null, "", postHref(post.id));
						}
					}}
					open={!editClosed}
					post={post}
				/>
			) : null}
		</div>
	);
}
