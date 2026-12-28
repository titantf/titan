"use client";

import { Button } from "@hype/ui/components/button";
import { useEffect, useRef } from "react";
import { MoreSkeleton } from "@/components/site/load-more";
import { useMoreByButton } from "@/components/updates/more-by-button";
import { watchEnd } from "@/lib/scroll-area";

/**
 * The end of the feed: the next page loads on its own as the reader nears
 * the last post (#353), with "Load more" kept for keyboards and for a page
 * that failed or goes on below the feed (`MoreByButton`, once a first page is
 * in full: `short`); then the note that the last post is shown.
 */
export function FeedEnd({
	hasMore,
	hasPosts,
	loading,
	failed,
	onMore,
	onRecent,
	short = false,
}: {
	hasMore: boolean;
	hasPosts: boolean;
	loading: boolean;
	/** The last page did not load: only the button asks again. */
	failed: boolean;
	onMore: () => void;
	/** Given where more posts are in Recent. */
	onRecent?: () => void;
	/** The page came with fewer posts than a first page has. */
	short?: boolean;
}) {
	const sentinel = useRef<HTMLDivElement>(null);
	const more = useRef(onMore);
	more.current = onMore;
	const byButton = useMoreByButton();
	const watching = hasMore && !(loading || failed || (byButton && !short));

	// Watched inside the box that scrolls the feed (the window when none
	// does). Set up again after each page, so a sentinel still in view asks
	// for the next one; a reader already below the feed asks for none.
	useEffect(() => {
		const node = sentinel.current;
		if (!(node && watching)) {
			return;
		}
		const stop = watchEnd(node, "600px", () => {
			stop();
			more.current();
		});
		return stop;
	}, [watching]);

	return (
		<>
			<div aria-hidden="true" ref={sentinel} />
			{hasMore && loading ? (
				<div className="px-4 py-5">
					<MoreSkeleton
						className="h-24 rounded-xl"
						label="Loading more posts"
					/>
				</div>
			) : null}
			{hasMore && !loading ? (
				<div className="flex justify-center px-4 py-5">
					<Button
						className="rounded-full px-5"
						onClick={onMore}
						size="lg"
						variant="outline"
					>
						{failed ? "Couldn't load more. Retry" : "Load more"}
					</Button>
				</div>
			) : null}
			{hasPosts && !hasMore && onRecent ? (
				<div className="flex justify-center px-4 py-6">
					<Button
						className="rounded-full px-5"
						onClick={onRecent}
						size="lg"
						variant="outline"
					>
						See recent posts
					</Button>
				</div>
			) : null}
			{hasPosts && !(hasMore || onRecent) ? (
				<p className="py-8 text-center text-muted-foreground text-sm">
					You reached the first post.
				</p>
			) : null}
		</>
	);
}
