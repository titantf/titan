"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import type { InfiniteData } from "@tanstack/react-query";
import {
	useInfiniteQuery,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import { FlagIcon, LockIcon, ReplyIcon, Trash2Icon, XIcon } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { RollingNumber } from "@/components/core/micro/rolling-number";
import { RelativeTime } from "@/components/site/relative-time";
import { SIDE_TITLE } from "@/components/site/section-title";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { CommentBox, CommentBoxActions } from "@/components/social/comment-box";
import { LikeHeart } from "@/components/social/like-heart";
import { ReportContentDialog } from "@/components/support/report-content-dialog";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useInvalidateMe } from "@/hooks/use-me";
import { announce, moveFocus, scrollBehavior } from "@/lib/a11y";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { errorMessage } from "@/lib/error-message";
import { toast } from "@/lib/toast";
import { AuthorChip } from "./author-chip";
import { ForumMarkdown } from "./forum-markdown";
import { MarkdownEditor } from "./markdown-editor";
import type { CommentItem, CreateCommentResponse } from "./types";
import { COMMENTS_PAGE_SIZE, rewardMessage } from "./types";

export const commentsKey = (threadId: string) =>
	["forum", "thread", threadId, "comments"] as const;

/** One page of top-level comments (GET /api/forum/threads/:id/comments). */
export interface CommentsData {
	items: CommentItem[];
	nextCursor?: string | null;
	total: number;
}

/** The reply composer's textarea (focus target after Post / Cancel / Reply). */
const REPLY_INPUT_ID = "reply-input";

const commentsUrl = (threadId: string) =>
	`/api/forum/threads/${threadId}/comments`;

function CommentCard({
	comment,
	signedIn,
	isReply,
	onReply,
	onChanged,
}: {
	comment: CommentItem;
	signedIn: boolean;
	isReply?: boolean;
	onReply: (c: CommentItem) => void;
	onChanged: () => void;
}) {
	const [liked, setLiked] = useState(comment.liked);
	const [likes, setLikes] = useState(comment.likes);
	const like = useMutation({
		mutationFn: (next: boolean) =>
			api.put<{ liked: boolean; likes: number }>(
				`/api/forum/comments/${comment.id}/like`,
				{ liked: next }
			),
		// Shown at once, so the heart fills on the tap, not after the server.
		onMutate: (next) => {
			const previous = { liked, likes };
			setLiked(next);
			setLikes((n) => Math.max(0, n + (next ? 1 : -1)));
			return previous;
		},
		onError: (error, _next, previous) => {
			if (previous) {
				setLiked(previous.liked);
				setLikes(previous.likes);
			}
			toast.error(errorMessage(error));
		},
		onSuccess: (r) => {
			setLiked(r.liked);
			setLikes(r.likes);
		},
	});
	const remove = useMutation({
		mutationFn: () => api.delete(`/api/forum/comments/${comment.id}`),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: () => {
			toast.success("Comment deleted.");
			onChanged();
		},
	});
	return (
		<article
			className={cn("group scroll-mt-20 space-y-2", isReply ? "py-2" : "py-3")}
			id={`comment-${comment.id}`}
		>
			<header className="flex items-center gap-2 text-xs">
				<AuthorChip author={comment.author} />
				<span className="text-muted-foreground">
					<RelativeTime date={comment.createdAt} withTitle />
				</span>
				<div className="text-muted-foreground ml-auto flex items-center gap-0.5">
					<Button
						aria-label={liked ? "Unlike" : "Like"}
						aria-pressed={liked}
						className={cn("gap-1 px-1.5", liked && "text-foreground")}
						disabled={!signedIn}
						onClick={() => {
							// Not disabled while saving, so the heart's pop isn't dimmed.
							if (!like.isPending) {
								like.mutate(!liked);
							}
						}}
						size="xs"
						variant="ghost"
					>
						<LikeHeart className="size-3.5" liked={liked} />
						<RollingNumber
							format={(n) => (n > 0 ? String(n) : "")}
							value={likes}
						/>
					</Button>
					{signedIn ? (
						<Button
							aria-label="Reply"
							onClick={() => onReply(comment)}
							size="icon-xs"
							variant="ghost"
						>
							<ReplyIcon />
						</Button>
					) : null}
					{signedIn && !comment.canDelete ? (
						<ReportContentDialog
							targetId={comment.id}
							trigger={
								<Button aria-label="Report" size="icon-xs" variant="ghost" />
							}
							type="forum_comment"
						>
							<FlagIcon />
						</ReportContentDialog>
					) : null}
					{comment.canDelete ? (
						<ConfirmDialog
							confirmLabel="Delete"
							description="Your comment will be removed and will no longer be available for viewing. Are you sure you want to continue?"
							destructive
							onConfirm={() => remove.mutate()}
							title="Delete Comment"
							trigger={
								<Button aria-label="Delete" size="icon-xs" variant="ghost" />
							}
						>
							<Trash2Icon />
						</ConfirmDialog>
					) : null}
				</div>
			</header>
			<ForumMarkdown html={comment.html} />
			{comment.replies.length > 0 ? (
				<div className="bg-tint mb-3 ml-3 rounded-xl px-4">
					{comment.replies.map((r) => (
						<CommentCard
							comment={r}
							isReply
							key={r.id}
							onChanged={onChanged}
							onReply={onReply}
							signedIn={signedIn}
						/>
					))}
				</div>
			) : null}
		</article>
	);
}

function Composer({
	threadId,
	replyTo,
	onCancelReply,
	onPosted,
}: {
	threadId: string;
	replyTo: CommentItem | null;
	onCancelReply: () => void;
	onPosted: (comment: CommentItem) => void;
}) {
	const [content, setContent] = useState("");
	const form = useFormErrors();
	const invalidateMe = useInvalidateMe();
	const attempt = useAttemptKey();
	const post = useMutation({
		mutationFn: () => {
			const body = { content, replyTo: replyTo?.id ?? null };
			return api.post<CreateCommentResponse>(
				`/api/forum/threads/${threadId}/comments`,
				body,
				{ idempotencyKey: attempt.keyFor({ body, threadId }) }
			);
		},
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: (r) => {
			attempt.reset();
			setContent("");
			onCancelReply();
			onPosted(r.comment);
			const reward = rewardMessage(r.reward);
			if (reward) {
				toast.success(reward);
				invalidateMe();
			} else {
				announce("Reply posted.");
			}
			requestAnimationFrame(() =>
				document
					.querySelector(`#comment-${r.comment.id}`)
					?.scrollIntoView({ behavior: scrollBehavior(), block: "center" })
			);
			// The composer stays the focus target for a follow-up reply.
			moveFocus(`#${REPLY_INPUT_ID}`);
		},
	});
	// The Home composer's card, with the forum's own hotbar inside it.
	return (
		<CommentBox id="reply">
			<form
				noValidate
				onSubmit={form.onSubmit(
					() => post.mutate(),
					() => ({
						[REPLY_INPUT_ID]: content.trim() ? null : "Write a reply first.",
					})
				)}
			>
				{replyTo ? (
					<div className="text-muted-foreground flex items-center gap-1.5 pt-1 text-xs">
						<ReplyIcon className="size-3.5" />
						Replying to{" "}
						<span className="text-foreground font-medium">
							{replyTo.author.name}
						</span>
						<Button
							aria-label="Cancel reply"
							onClick={() => {
								onCancelReply();
								moveFocus(`#${REPLY_INPUT_ID}`);
							}}
							size="icon-xs"
							type="button"
							variant="ghost"
						>
							<XIcon />
						</Button>
					</div>
				) : null}
				<MarkdownEditor
					actions={
						<CommentBoxActions
							canSend
							hasDraft={content.length > 0}
							label={post.isPending ? "Posting…" : "Post"}
							onCancel={() => {
								setContent("");
								form.clear(REPLY_INPUT_ID);
								// This button unmounts with the draft: back to the composer.
								moveFocus(`#${REPLY_INPUT_ID}`);
							}}
							pending={post.isPending}
							submit
						/>
					}
					aria-label={replyTo ? `Reply to ${replyTo.author.name}` : "Reply"}
					describedBy={form.invalid(REPLY_INPUT_ID)["aria-describedby"]}
					id={REPLY_INPUT_ID}
					invalid={form.invalid(REPLY_INPUT_ID)["aria-invalid"]}
					maxLength={10_000}
					minimal
					onChange={(v) => {
						setContent(v);
						form.clear(REPLY_INPUT_ID);
					}}
					placeholder="Write a reply…"
					value={content}
				/>
				{form.error(REPLY_INPUT_ID)}
			</form>
		</CommentBox>
	);
}

/** "N Replies" list with one nesting level + reply composer (legacy load_thread.php). */
export function ThreadComments({
	threadId,
	initial,
	signedIn,
	canComment,
	locked,
	onChanged,
}: {
	threadId: string;
	initial: CommentsData;
	signedIn: boolean;
	canComment: boolean;
	locked: boolean;
	onChanged: () => void;
}) {
	const queryClient = useQueryClient();
	const [replyTo, setReplyTo] = useState<CommentItem | null>(null);
	// Top-level comments posted here that are not on a loaded page yet (a long
	// thread's newest comments live on its last page).
	const [posted, setPosted] = useState<CommentItem[]>([]);
	const comments = useInfiniteQuery({
		getNextPageParam: (last: CommentsData) => last.nextCursor ?? undefined,
		initialData: {
			pageParams: [undefined],
			pages: [initial],
		} satisfies InfiniteData<CommentsData, string | undefined>,
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) =>
			api.get<CommentsData>(commentsUrl(threadId), {
				...(pageParam ? { cursor: pageParam } : {}),
				limit: COMMENTS_PAGE_SIZE,
			}),
		queryKey: commentsKey(threadId),
		staleTime: 15_000,
	});
	const { pages } = comments.data;
	const total = pages.at(-1)?.total ?? initial.total;
	const loaded = pages.flatMap((p) => p.items);
	const loadedIds = new Set(loaded.map((c) => c.id));
	const items = [
		...loaded,
		...(comments.hasNextPage ? posted.filter((c) => !loadedIds.has(c.id)) : []),
	];
	const refresh = () => {
		queryClient.invalidateQueries({ queryKey: commentsKey(threadId) });
		onChanged();
	};
	const onPosted = (comment: CommentItem) => {
		if (!comment.parentId) {
			setPosted((list) => [...list, comment]);
		}
		refresh();
	};
	const startReply = (c: CommentItem) => {
		setReplyTo(c);
		document
			.querySelector("#reply")
			?.scrollIntoView({ behavior: scrollBehavior(), block: "center" });
		moveFocus(`#${REPLY_INPUT_ID}`);
	};
	return (
		<section className="space-y-4">
			<h2 className={SIDE_TITLE}>
				{total} {total === 1 ? "reply" : "replies"}
			</h2>
			{items.length > 0 ? (
				<div className="space-y-2">
					{items.map((c) => (
						<div className="bg-card rounded-2xl px-4" key={c.id}>
							<CommentCard
								comment={c}
								onChanged={refresh}
								onReply={startReply}
								signedIn={signedIn}
							/>
						</div>
					))}
				</div>
			) : null}
			{comments.hasNextPage ? (
				<Button
					className="w-full"
					data-testid="comments-load-more"
					disabled={comments.isFetchingNextPage}
					onClick={() => comments.fetchNextPage()}
					variant="outline"
				>
					{comments.isFetchingNextPage
						? "Loading…"
						: `Load more replies (${Math.max(total - loaded.length, 0)} more)`}
				</Button>
			) : null}
			{canComment ? (
				<Composer
					onCancelReply={() => setReplyTo(null)}
					onPosted={onPosted}
					replyTo={replyTo}
					threadId={threadId}
				/>
			) : null}
			{locked ? (
				<p className="bg-card text-muted-foreground flex items-center gap-2 rounded-2xl p-4 text-sm">
					<LockIcon className="size-4" />
					This thread is locked. No further replies allowed.
				</p>
			) : null}
			{signedIn ? null : (
				<div className="bg-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4 text-sm">
					<span className="text-muted-foreground">
						Sign in with Steam to reply.
					</span>
					<SteamSignInButton />
				</div>
			)}
		</section>
	);
}
