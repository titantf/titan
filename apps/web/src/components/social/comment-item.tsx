"use client";

import { Button } from "@hype/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import { cn } from "@hype/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import {
	CopyIcon,
	EllipsisIcon,
	FlagIcon,
	ReplyIcon,
	Trash2Icon,
} from "lucide-react";
import { useState } from "react";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { Prose } from "@/components/site/prose";
import { ReportContentDialog } from "@/components/support/report-content-dialog";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { AuthorAvatar, AuthorLine } from "./author";
import { AuthorLiked, PostAuthorBadge } from "./author-marks";
import { useCommentGestures } from "./comment-gestures";
import { isPendingComment } from "./comment-threads";
import { errorToast } from "./feedback";
import { LikeButton } from "./like-button";
import { TimeAgo } from "./time-ago";
import type { AuthorSummary, FeedComment } from "./types";

/**
 * `page`: the post's own page. `inline`: under a post in the feed. `sheet`:
 * the phone's comments sheet.
 */
export type CommentsLayout = "page" | "inline" | "sheet";

/**
 * The round reply mark that shows behind a comment as it slides right; it
 * fills in once letting go would answer.
 */
function SwipeHint({ offset, armed }: { offset: number; armed: boolean }) {
	if (offset <= 0) {
		return null;
	}
	return (
		<span
			aria-hidden="true"
			className={cn(
				"absolute top-1/2 left-1 flex size-8 -translate-y-1/2 items-center justify-center rounded-full transition-colors duration-150",
				armed ? "bg-foreground text-background" : "bg-muted text-foreground/60"
			)}
			style={{ opacity: Math.min(1, offset / 40) }}
		>
			<ReplyIcon className="size-4" />
		</span>
	);
}

/** The comment's menu (copy, report, delete) and the dialogs it opens. */
function CommentMenu({
	comment,
	open,
	onOpenChange,
	onDeleted,
}: {
	comment: FeedComment;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onDeleted: () => void;
}) {
	const [confirm, setConfirm] = useState(false);
	const [reporting, setReporting] = useState(false);
	const remove = useMutation({
		mutationFn: () => api.delete(`/api/social/comments/${comment.id}`),
		onError: (error) => errorToast(error),
		onSuccess: () => {
			toast.success("Comment deleted");
			onDeleted();
		},
	});
	const copy = async () => {
		try {
			await navigator.clipboard.writeText(comment.message);
			toast.success("Copied");
		} catch {
			toast.error("Couldn't copy the comment");
		}
	};
	return (
		<>
			<DropdownMenu onOpenChange={onOpenChange} open={open}>
				<DropdownMenuTrigger
					render={
						<Button
							aria-label="Comment actions"
							className="shrink-0 text-muted-foreground"
							data-tap=""
							size="icon-xs"
							variant="ghost"
						/>
					}
				>
					<EllipsisIcon />
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end">
					<DropdownMenuItem onClick={copy}>
						<CopyIcon /> Copy text
					</DropdownMenuItem>
					{comment.canReport ? (
						<DropdownMenuItem onClick={() => setReporting(true)}>
							<FlagIcon /> Report
						</DropdownMenuItem>
					) : null}
					{comment.canDelete ? (
						<DropdownMenuItem
							onClick={() => setConfirm(true)}
							variant="destructive"
						>
							<Trash2Icon /> Delete
						</DropdownMenuItem>
					) : null}
				</DropdownMenuContent>
			</DropdownMenu>
			<ConfirmDialog
				confirmLabel="Delete"
				description="This comment will be removed from the post."
				destructive
				onConfirm={() => remove.mutate()}
				onOpenChange={setConfirm}
				open={confirm}
				title="Delete comment?"
			/>
			<ReportContentDialog
				onOpenChange={setReporting}
				open={reporting}
				targetId={comment.id}
				type="comment"
			/>
		</>
	);
}

/** Like and Reply under a comment, and the post author's like mark. */
function CommentActions({
	comment,
	postAuthor,
	viewerIsPostAuthor,
	canReply,
	onReply,
}: {
	comment: FeedComment;
	postAuthor: AuthorSummary | null;
	viewerIsPostAuthor: boolean;
	canReply: boolean;
	onReply: (comment: FeedComment) => void;
}) {
	// The author's own like shows on their photo at once, not after a reload.
	const [authorLiked, setAuthorLiked] = useState(comment.likedByPostAuthor);
	return (
		<div
			className="mt-1 -ml-2 flex items-center gap-1 text-muted-foreground"
			data-comment-actions=""
		>
			<LikeButton
				endpoint={`/api/social/comments/${comment.id}/like`}
				initialCount={comment.likeCount}
				initialLiked={comment.liked}
				onLikedChange={
					viewerIsPostAuthor && !comment.byPostAuthor
						? setAuthorLiked
						: undefined
				}
			/>
			{canReply ? (
				<Button
					aria-label={`Reply to ${comment.author.name}`}
					data-tap=""
					onClick={() => onReply(comment)}
					size="xs"
					variant="ghost"
				>
					<ReplyIcon className="size-3.5" strokeWidth={2.5} />
					Reply
				</Button>
			) : null}
			{postAuthor && authorLiked ? (
				<AuthorLiked
					author={postAuthor}
					className="ml-1"
					fresh={!comment.likedByPostAuthor}
				/>
			) : null}
		</div>
	);
}

export function CommentItem({
	comment,
	layout,
	nested = false,
	postAuthor,
	viewerIsPostAuthor,
	canReply,
	onReply,
	onDeleted,
}: {
	comment: FeedComment;
	layout: CommentsLayout;
	/** A reply, drawn under its comment. */
	nested?: boolean;
	/** Who wrote the post (null: a news or system post). */
	postAuthor: AuthorSummary | null;
	viewerIsPostAuthor: boolean;
	canReply: boolean;
	onReply: (comment: FeedComment) => void;
	onDeleted: () => void;
}) {
	const [menu, setMenu] = useState(false);
	const pending = isPendingComment(comment);
	const gestures = useCommentGestures({
		canSwipe: canReply && !pending,
		onLongPress: () => setMenu(true),
		onSwipe: () => onReply(comment),
	});
	const page = layout === "page";
	const sheet = layout === "sheet";
	// The sheet follows the phone apps: 28px photos at every depth.
	const avatarSize =
		sheet || !(nested || layout === "inline") ? "default" : "sm";
	const avatarClass = sheet ? "size-7" : undefined;
	const metaText = sheet ? "text-[13px]" : "text-xs";
	if (pending) {
		return (
			<li
				aria-busy="true"
				className={cn(
					"flex gap-3 py-2 opacity-60",
					page && "px-4 py-3",
					layout === "sheet" && "px-4",
					nested && "pl-0"
				)}
				data-comment=""
				data-comment-id={comment.id}
			>
				<AuthorAvatar
					author={comment.author}
					className={avatarClass}
					size={avatarSize}
				/>
				<div className="min-w-0 flex-1">
					<div
						className={cn(
							"flex min-w-0 items-center gap-1.5 text-muted-foreground",
							metaText
						)}
					>
						<AuthorLine author={comment.author} />
						<span aria-hidden="true">·</span>
						<span>Posting…</span>
					</div>
					<p className="mt-0.5 whitespace-pre-wrap break-words text-sm">
						{comment.message}
					</p>
				</div>
			</li>
		);
	}
	return (
		<li
			className={cn(
				"relative flex touch-pan-y scroll-mt-24 gap-3 rounded-2xl transition-colors target:bg-brand/10",
				page ? "px-4 py-3 hover:bg-muted/50" : "py-2",
				sheet && "px-4",
				nested && "pl-0"
			)}
			data-comment=""
			data-comment-id={comment.id}
			id={`comment-${comment.id}`}
			{...gestures.handlers}
		>
			<SwipeHint armed={gestures.armed} offset={gestures.offset} />
			<div
				className={cn(
					"flex min-w-0 flex-1 gap-3",
					gestures.offset === 0 &&
						"transition-transform duration-200 ease-out motion-reduce:transition-none"
				)}
				style={
					gestures.offset > 0
						? { transform: `translateX(${gestures.offset}px)` }
						: undefined
				}
			>
				<AuthorAvatar
					author={comment.author}
					className={avatarClass}
					size={avatarSize}
				/>
				<div className="min-w-0 flex-1">
					<div className="flex items-center justify-between gap-2">
						<div
							className={cn(
								"flex min-w-0 items-center gap-1.5 text-muted-foreground",
								metaText
							)}
						>
							<AuthorLine author={comment.author} />
							{comment.byPostAuthor ? <PostAuthorBadge /> : null}
							<span aria-hidden="true">·</span>
							<TimeAgo
								className="shrink-0 whitespace-nowrap"
								date={comment.createdAt}
							/>
						</div>
						<CommentMenu
							comment={comment}
							onDeleted={onDeleted}
							onOpenChange={setMenu}
							open={menu}
						/>
					</div>
					<Prose
						className={cn("mt-0.5", page && "text-[15px]")}
						html={comment.html}
					/>
					<CommentActions
						canReply={canReply}
						comment={comment}
						onReply={onReply}
						postAuthor={postAuthor}
						viewerIsPostAuthor={viewerIsPostAuthor}
					/>
				</div>
			</div>
		</li>
	);
}
