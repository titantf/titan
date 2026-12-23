"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { MessageCircleIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { type ReactNode, type RefObject, useState } from "react";
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { formatCompact, formatNumberFull } from "@/lib/format";
import { ROW_BUTTON, ROW_ICON, ROW_TEXT } from "./action-row";
import { LikeButton, type LikeControl } from "./like-button";
import type { FeedPost } from "./types";

/*
 * The action row under every post, comment and forum reply (#800, #518,
 * #1416): Like and Reply as Threads and Instagram draw them (the link is in
 * the menu, #1415). 22px icons in round 36px buttons (44px to a finger),
 * counts at 15px in the text colour, the exact number in each label. A post's
 * like count is a button of its own that opens the Likes list.
 * The feed, the post page, profiles, the forum and the launcher all draw this
 * one row. The quiet look rewrites it as words through `data-post-actions`
 * (site-looks.css).
 */

const PostLikesDialog = dynamic(
	() => import("./post-likes-dialog").then((m) => m.PostLikesDialog),
	{ ssr: false }
);

/** Accessible name of the comments button: the exact count, or "Comments". */
export const commentsLabel = (count: number) => {
	if (count === 0) {
		return "Comments";
	}
	return count === 1 ? "1 comment" : `${formatNumberFull(count)} comments`;
};

/** Likes and replies in one row; what they do is up to the caller. */
export function ActionRow({
	children,
	className,
	commentButton,
	count,
	countLabel,
	expanded,
	label,
	like,
	onComment,
	onCommentPointerDown,
}: {
	/** After the actions. */
	children?: ReactNode;
	className?: string;
	commentButton?: RefObject<HTMLButtonElement | null>;
	/** Replies. */
	count: number;
	/** The replies in words, on hover. */
	countLabel?: string;
	expanded?: boolean;
	/** The reply button's name to a screen reader. */
	label: string;
	like: {
		control?: RefObject<LikeControl | null>;
		count: number;
		disabled?: boolean;
		endpoint: string;
		liked: boolean;
		onCountClick?: () => void;
		onLikedChange?: (liked: boolean) => void;
	};
	/** Without it nobody can reply here: the button is left out. */
	onComment?: () => void;
	onCommentPointerDown?: () => void;
}) {
	return (
		<div
			className={cn("-ml-2 flex items-center gap-1 text-foreground", className)}
			data-post-actions=""
		>
			<LikeButton
				control={like.control}
				disabled={like.disabled}
				endpoint={like.endpoint}
				initialCount={like.count}
				initialLiked={like.liked}
				onCountClick={like.onCountClick}
				onLikedChange={like.onLikedChange}
				size="row"
			/>
			{onComment ? (
				<Button
					aria-expanded={expanded}
					aria-label={label}
					className={cn(ROW_BUTTON, "gap-1.5 px-[7px]", count > 0 && "pr-2.5")}
					data-tap=""
					onClick={onComment}
					onPointerDown={onCommentPointerDown}
					ref={commentButton}
					title={countLabel}
					variant="ghost"
				>
					<MessageCircleIcon className={ROW_ICON} strokeWidth={2} />
					<span data-quiet-word="">reply</span>
					{count > 0 ? (
						<span className={cn(ROW_TEXT, "tabular-nums")}>
							{formatCompact(count)}
						</span>
					) : null}
				</Button>
			) : null}
			{children}
		</div>
	);
}

/** A post's own row: its likes open the list of who liked it. */
export function PostActionRow({
	post,
	commentCount,
	commentsOpen,
	onComment,
	onCommentPointerDown,
	commentButton,
	likeControl,
	className,
	children,
}: {
	post: Pick<FeedPost, "id" | "likeCount" | "liked">;
	commentCount: number;
	/** Whether the comments are open (not set where the button jumps to them). */
	commentsOpen?: boolean;
	onComment: () => void;
	onCommentPointerDown?: () => void;
	commentButton?: RefObject<HTMLButtonElement | null>;
	likeControl?: RefObject<LikeControl | null>;
	className?: string;
	/** After the actions (an announcement's time and menu). */
	children?: ReactNode;
}) {
	const [likesOpen, setLikesOpen] = useState(false);
	const likesMounted = useOpenedOnce(likesOpen);
	return (
		<ActionRow
			className={className}
			commentButton={commentButton}
			count={commentCount}
			countLabel={commentCount > 0 ? commentsLabel(commentCount) : undefined}
			expanded={commentsOpen}
			label={commentsLabel(commentCount)}
			like={{
				control: likeControl,
				count: post.likeCount,
				endpoint: `/api/social/posts/${post.id}/like`,
				liked: post.liked,
				onCountClick: () => setLikesOpen(true),
			}}
			onComment={onComment}
			onCommentPointerDown={onCommentPointerDown}
		>
			{children}
			{likesMounted ? (
				<PostLikesDialog
					onOpenChange={setLikesOpen}
					open={likesOpen}
					postId={post.id}
				/>
			) : null}
		</ActionRow>
	);
}
