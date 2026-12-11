"use client";

import { cn } from "@hype/ui/lib/utils";
import { ArrowUpIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { scrollBehavior } from "@/lib/a11y";

const postsWord = (count: number) => (count === 1 ? "post" : "posts");

/**
 * New posts that came in while the feed was open. In place, a "Show N new
 * posts" bar; scrolled down past it, a pill floats under the feed's top bar
 * instead (Threads, Instagram), so nothing jumps under the reader. Tapping
 * either adds the posts and, from the pill, goes back up to them.
 */
export function PendingPosts({
	count,
	onShow,
	sticky,
}: {
	count: number;
	onShow: () => void;
	/** The feed's top bar sticks to the window (the pill goes under it). */
	sticky: boolean;
}) {
	const anchor = useRef<HTMLDivElement>(null);
	const [passed, setPassed] = useState(false);

	useEffect(() => {
		const el = anchor.current;
		if (!(el && count > 0)) {
			return;
		}
		const watch = new IntersectionObserver(([entry]) => {
			// Only "above the screen" counts: below it the reader has not got there.
			setPassed(
				Boolean(
					entry && !entry.isIntersecting && entry.boundingClientRect.top < 0
				)
			);
		});
		watch.observe(el);
		return () => watch.disconnect();
	}, [count]);

	if (count === 0) {
		return null;
	}

	const showFromPill = () => {
		onShow();
		setPassed(false);
		anchor.current?.scrollIntoView({
			behavior: scrollBehavior(),
			block: "start",
		});
	};

	return (
		<>
			<div
				aria-hidden={!passed}
				className={cn(
					"pointer-events-none sticky z-10 flex h-0 justify-center",
					sticky ? "top-[4.25rem]" : "top-3"
				)}
			>
				<button
					className="new-posts-pill relative flex h-9 items-center gap-1.5 rounded-full bg-foreground px-4 font-semibold text-[13.5px] text-background shadow-lg outline-none after:absolute after:-inset-1 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
					data-shown={passed ? "" : undefined}
					data-tap=""
					onClick={showFromPill}
					tabIndex={passed ? 0 : -1}
					type="button"
				>
					<ArrowUpIcon aria-hidden="true" className="size-4" />
					{count} new {postsWord(count)}
				</button>
			</div>
			<div className="scroll-mt-20" ref={anchor}>
				<button
					className="mx-4 my-1 flex w-[calc(100%-2rem)] items-center justify-center gap-2 rounded-full bg-brand/10 py-2.5 font-semibold text-brand-text text-sm outline-none transition-colors hover:bg-brand/15 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
					onClick={onShow}
					type="button"
				>
					<ArrowUpIcon aria-hidden="true" className="size-4" />
					Show {count} new {postsWord(count)}
				</button>
			</div>
		</>
	);
}
