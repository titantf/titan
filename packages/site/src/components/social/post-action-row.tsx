"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { MessageCircleIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { type ReactNode, type RefObject, useRef, useState } from "react";
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { RollingNumber } from "@/components/core/micro/rolling-number";
import { formatNumberFull } from "@/lib/format";
import { ROW_BUTTON, ROW_ICON, ROW_TEXT } from "./action-row";
import {
	compactOrNothing,
	fullOrNothing,
	LikeButton,
	type LikeControl,
} from "./like-button";
import { type RowReactions, useRowReactions } from "./reactions/row-reactions";
import type { FeedPost } from "./types";
import { type CountsOf, postCounts, useLiveCounts } from "./use-live-counts";

/*
 * The action row under every post, comment and forum reply (#800, #518,
 * #1416): Like and Reply as Threads and Instagram draw them (the link is in
 * the menu, #1415). 22px icons in round 36px buttons (44px to a finger),
 * counts at 15px in the text colour, the exact number in each label. A post's
 * like count is a button of its own that opens the Likes list. Both counts
 * follow the server while the row is on screen (#1567) and roll to the new
 * number. Where the author allows reactions (#6345), holding the heart or the
 * button after Reply opens them, and they stand under the row.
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
	live,
	onComment,
	onCommentPointerDown,
	reactions,
}: {
	/** After the actions. */
	children?: ReactNode;
	className?: string;
	commentButton?: RefObject<HTMLButtonElement | null>;
	/** Replies, as loaded. */
	count: number;
	/** The replies in words, on hover. */
	countLabel?: (count: number) => string | undefined;
	expanded?: boolean;
	/** The reply button's name to a screen reader. */
	label: (count: number) => string;
	like: {
		/** The viewer wrote the post this comment is under. */
		asPostAuthor?: boolean;
		control?: RefObject<LikeControl | null>;
		count: number;
		disabled?: boolean;
		endpoint: string;
		id: string;
		liked: boolean;
		onCountClick?: () => void;
		onLikedChange?: (liked: boolean) => void;
	};
	/** Whose counts are kept up to date. Without it they stay as loaded. */
	live?: CountsOf;
	/** Without it nobody can reply here: the button is left out. */
	onComment?: () => void;
	onCommentPointerDown?: () => void;
	/** Without it a hold on the heart does nothing. */
	reactions?: RowReactions;
}) {
	const { counts, row, saidAt } = useLiveCounts<HTMLDivElement>(live);
	const replies = counts?.commentCount ?? count;
	const ownControl = useRef<LikeControl | null>(null);
	const control = like.control ?? ownControl;
	const { button, chips, hold, tray } = useRowReactions({
		counts,
		heart: control,
		id: like.id,
		of: reactions,
		saidAt,
	});
	return (
		<>
			<div
				className={cn(
					"-ml-2 flex items-center gap-1 text-foreground max-[19rem]:flex-wrap",
					className
				)}
				data-post-actions=""
				ref={row}
			>
				<LikeButton
					asPostAuthor={like.asPostAuthor}
					control={control}
					disabled={like.disabled}
					endpoint={like.endpoint}
					hold={hold}
					id={like.id}
					initialCount={counts?.likeCount ?? like.count}
					initialLiked={like.liked}
					onCountClick={like.onCountClick}
					onLikedChange={like.onLikedChange}
					size="row"
				/>
				{onComment ? (
					<Button
						aria-expanded={expanded}
						aria-label={label(replies)}
						className={cn(
							ROW_BUTTON,
							"gap-1.5 px-[7px]",
							replies > 0 && "pr-2.5"
						)}
						data-tap=""
						onClick={onComment}
						onPointerDown={onCommentPointerDown}
						ref={commentButton}
						title={countLabel?.(replies)}
						variant="ghost"
					>
						<MessageCircleIcon className={ROW_ICON} strokeWidth={2} />
						<span data-quiet-word="">reply</span>
						{/* Always mounted, so the first reply's count rolls in too. */}
						<RollingNumber
							className={cn(ROW_TEXT, "tabular-nums")}
							format={compactOrNothing}
							full={fullOrNothing}
							value={replies}
						/>
					</Button>
				) : null}
				{button}
				{children}
			</div>
			{chips}
			{tray}
		</>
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
	post: Pick<
		FeedPost,
		"allowReactions" | "guild" | "id" | "likeCount" | "liked" | "reactions"
	>;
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
			countLabel={(n) => (n > 0 ? commentsLabel(n) : undefined)}
			expanded={commentsOpen}
			label={commentsLabel}
			like={{
				control: likeControl,
				count: post.likeCount,
				endpoint: `/api/social/posts/${post.id}/like`,
				id: post.id,
				liked: post.liked,
				onCountClick: () => setLikesOpen(true),
			}}
			live={postCounts(post)}
			onComment={onComment}
			onCommentPointerDown={onCommentPointerDown}
			reactions={{
				address: `/api/social/posts/${post.id}`,
				allow: Boolean(post.allowReactions),
				groups: post.reactions,
				label: "Add reaction",
			}}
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
