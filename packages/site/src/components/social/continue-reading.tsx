"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import {
	ArrowDownIcon,
	CheckCheckIcon,
	LoaderCircleIcon,
	XIcon,
} from "lucide-react";
import { useEffect, useRef } from "react";

const PILL_BUTTON =
	"relative flex h-full items-center outline-none after:absolute after:-inset-y-1 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

/**
 * The button to where the reader left off (#6991), over the top of the feed so
 * no post moves for it. It goes once they scroll on by a screen: then they
 * read from the top.
 */
export function ContinueReading({
	going,
	onClose,
	onGo,
	shown,
}: {
	/** On the way there: the posts are being read. */
	going: boolean;
	onClose: () => void;
	onGo: () => void;
	shown: boolean;
}) {
	const anchor = useRef<HTMLDivElement>(null);
	const close = useRef(onClose);
	close.current = onClose;
	const waiting = shown && !going;

	useEffect(() => {
		const list = anchor.current?.parentElement;
		if (!(list && waiting)) {
			return;
		}
		const start = list.getBoundingClientRect().top;
		const onScroll = () => {
			const moved = Math.abs(list.getBoundingClientRect().top - start);
			if (moved > window.innerHeight) {
				close.current();
			}
		};
		// Of the page, or of the box the feed scrolls in (Titan Desktop).
		const options = { capture: true, passive: true };
		window.addEventListener("scroll", onScroll, options);
		return () => window.removeEventListener("scroll", onScroll, options);
	}, [waiting]);

	return (
		<div
			className="pointer-events-none sticky top-[calc(var(--feed-top,0px)+4.25rem)] z-10 flex h-0 justify-center"
			inert={!shown}
			ref={anchor}
		>
			<div
				className="new-posts-pill flex h-10 items-center rounded-full bg-foreground font-semibold text-[13.5px] text-background shadow-lg"
				data-shown={shown ? "" : undefined}
			>
				<button
					aria-busy={going}
					className={cn(PILL_BUTTON, "gap-1.5 rounded-l-full pr-2 pl-4")}
					data-tap=""
					onClick={going ? undefined : onGo}
					type="button"
				>
					{going ? (
						<LoaderCircleIcon
							aria-hidden="true"
							className="size-4 animate-spin"
						/>
					) : (
						<ArrowDownIcon aria-hidden="true" className="size-4" />
					)}
					Continue where you left off
				</button>
				<button
					aria-label="Hide"
					className={cn(PILL_BUTTON, "w-11 justify-center rounded-r-full")}
					data-tap=""
					onClick={onClose}
					type="button"
				>
					<XIcon aria-hidden="true" className="size-4" />
				</button>
			</div>
		</div>
	);
}

/** Between the last new post and the newest one seen before. */
export function CaughtUp() {
	return (
		<p className="mx-4 my-2 flex items-center gap-3 text-muted-foreground text-sm before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
			<span className="flex items-center gap-1.5">
				<CheckCheckIcon aria-hidden="true" className="size-4" />
				You're all caught up
			</span>
		</p>
	);
}

/** Stands for the posts that are not loaded between two parts of the list. */
export function PostsBetween({
	failed,
	loading,
	onShow,
}: {
	failed: boolean;
	loading: boolean;
	onShow: () => void;
}) {
	return (
		<div className="flex justify-center px-4 py-3">
			<Button
				aria-busy={loading}
				className="rounded-full px-5"
				onClick={loading ? undefined : onShow}
				size="lg"
				variant="outline"
			>
				{loading ? (
					<LoaderCircleIcon aria-hidden="true" className="animate-spin" />
				) : null}
				{failed
					? "Couldn't load the posts. Retry"
					: "Show the posts in between"}
			</Button>
		</div>
	);
}
