"use client";

import { BottomSheet } from "@hype/ui/components/bottom-sheet";
import type { RefObject } from "react";
import { Num } from "@/components/core/num";
import { Comments } from "./comments";
import type { FeedPost } from "./types";

/**
 * A post's comments in a bottom sheet over the feed (phones): it opens at
 * half height, drags to full, and closes on a swipe down or a tap outside.
 * The feed under it keeps its place.
 */
export function CommentsSheet({
	post,
	open,
	onOpenChange,
	count,
	onCountChange,
	returnFocus,
}: {
	post: FeedPost;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	count: number;
	onCountChange: (delta: number) => void;
	/** The comment button, focused again when the sheet closes. */
	returnFocus: RefObject<HTMLButtonElement | null>;
}) {
	return (
		<BottomSheet
			aside={
				count > 0 ? (
					<span className="text-muted-foreground tabular-nums">
						<Num value={count} />
					</span>
				) : null
			}
			finalFocus={returnFocus}
			onOpenChange={onOpenChange}
			open={open}
			title="Comments"
		>
			<Comments
				layout="sheet"
				onCountChange={onCountChange}
				postAuthor={post.author}
				postId={post.id}
			/>
		</BottomSheet>
	);
}
