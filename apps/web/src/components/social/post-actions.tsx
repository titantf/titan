"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { MessageCircleIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Num } from "@/components/core/num";
import { LikeButton } from "./like-button";
import type { FeedPost } from "./types";

/** Accessible name of the comments toggle (the icon-only button at 0). */
export const commentsLabel = (count: number) => {
	if (count === 0) {
		return "Comments";
	}
	return count === 1 ? "1 comment" : `${count} comments`;
};

/**
 * The action line under a post: Like, then the comments toggle right next
 * to it. One row for every kind of post, so the spacing is the same
 * everywhere. `children` go after the two (an announcement puts its time
 * and menu there, pushed to the end). The Quiet look rewrites this row as
 * words through `data-post-actions` (site-looks.css).
 */
export function PostActions({
	post,
	commentCount,
	commentsOpen,
	onToggleComments,
	className,
	children,
}: {
	post: Pick<FeedPost, "id" | "likeCount" | "liked">;
	commentCount: number;
	commentsOpen: boolean;
	onToggleComments: () => void;
	className?: string;
	children?: ReactNode;
}) {
	return (
		<div
			className={cn("flex items-center gap-1 text-muted-foreground", className)}
			data-post-actions=""
		>
			<LikeButton
				endpoint={`/api/social/posts/${post.id}/like`}
				initialCount={post.likeCount}
				initialLiked={post.liked}
			/>
			<Button
				aria-expanded={commentsOpen}
				aria-label={commentsLabel(commentCount)}
				onClick={onToggleComments}
				size="xs"
				variant="ghost"
			>
				{/* Drawn to match the heart: same height and 1.5px line. */}
				<MessageCircleIcon className="size-3.5" strokeWidth={2.5} />
				<span data-quiet-word="">reply</span>
				{commentCount > 0 ? (
					<span className="tabular-nums">
						<Num value={commentCount} />
					</span>
				) : null}
			</Button>
			{children}
		</div>
	);
}
