"use client";

import { cn } from "@hype/ui/lib/utils";
import { RefreshCwIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { SpinSettle } from "@/components/core/micro/spin-settle";
import {
	PULL_THRESHOLD,
	pullDistance,
	pullIntent,
	pullReady,
} from "./pull-refresh";

/** Where the circle rests while hidden: its own height above the feed. */
const HIDDEN_OFFSET = 40;

interface PullHandlers {
	/** Whether a pull may start now. */
	canStart: () => boolean;
	/** The spinner distance while the finger is down, or 0 once it is let go. */
	onPull: (distance: number, dragging: boolean) => void;
	/** Let go past the threshold. */
	onRelease: () => void;
}

const pageTop = () => (document.scrollingElement?.scrollTop ?? 0) <= 0;

/**
 * Watches touches on the page for a pull down from its very top. The
 * listeners are passive, so they never hold up or cancel a scroll; a touch
 * that turns out to be a scroll or a sideways swipe is left alone.
 * Returns the function that stops watching.
 */
function watchPull(handlers: PullHandlers): () => void {
	let start: { x: number; y: number } | null = null;
	let pulling = false;
	let distance = 0;

	const stop = () => {
		start = null;
		pulling = false;
		distance = 0;
		handlers.onPull(0, false);
	};

	const onStart = (event: TouchEvent) => {
		const [touch] = event.touches;
		const free = event.touches.length === 1 && pageTop() && handlers.canStart();
		start = free && touch ? { x: touch.clientX, y: touch.clientY } : null;
		pulling = false;
		distance = 0;
	};

	// Before the finger has gone far enough to tell, nothing moves.
	const decide = (dx: number, dy: number) => {
		const intent = pullIntent(dx, dy);
		if (intent === "other") {
			start = null;
		}
		pulling = intent === "pull";
		return pulling;
	};

	const onMove = (event: TouchEvent) => {
		const [touch] = event.touches;
		if (!(start && touch)) {
			return;
		}
		if (!pageTop()) {
			// The page scrolled after all: leave the gesture to it.
			stop();
			return;
		}
		const dy = touch.clientY - start.y;
		if (!(pulling || decide(touch.clientX - start.x, dy))) {
			return;
		}
		const next = pullDistance(dy);
		if (pullReady(next) && !pullReady(distance)) {
			navigator.vibrate?.(10);
		}
		distance = next;
		handlers.onPull(next, true);
	};

	const onEnd = () => {
		const ready = pulling && pullReady(distance);
		stop();
		if (ready) {
			handlers.onRelease();
		}
	};

	const passive = { passive: true } as const;
	window.addEventListener("touchstart", onStart, passive);
	window.addEventListener("touchmove", onMove, passive);
	window.addEventListener("touchend", onEnd, passive);
	window.addEventListener("touchcancel", stop, passive);
	return () => {
		window.removeEventListener("touchstart", onStart);
		window.removeEventListener("touchmove", onMove);
		window.removeEventListener("touchend", onEnd);
		window.removeEventListener("touchcancel", stop);
	};
}

/**
 * Pull the feed down from the top of the page to load it again, on touch
 * screens, as on Update Night. The feed's refresh icon follows the finger at
 * half its pace; let go once it has come PULL_THRESHOLD px down to refresh.
 * While the feed is shown the page does not hand the overscroll on, so the
 * browser's own pull to refresh never reloads the whole page.
 * The parent must be `relative`: the circle sits at its top edge.
 */
export function PullToRefresh({
	onRefresh,
}: {
	onRefresh: () => Promise<unknown>;
}) {
	const [pull, setPull] = useState(0);
	const [dragging, setDragging] = useState(false);
	const [refreshing, setRefreshing] = useState(false);
	const refresh = useRef(onRefresh);
	const blocked = useRef<boolean>(false);

	useEffect(() => {
		refresh.current = onRefresh;
		blocked.current = refreshing;
	}, [onRefresh, refreshing]);

	useEffect(() => {
		if (!window.matchMedia("(pointer: coarse)").matches) {
			return;
		}
		const root = document.documentElement;
		const before = root.style.overscrollBehaviorY;
		root.style.overscrollBehaviorY = "contain";
		const unwatch = watchPull({
			// The comment sheet or any other open dialog keeps the gesture.
			canStart: () =>
				!(blocked.current || document.querySelector('[role="dialog"]')),
			onPull: (distance, down) => {
				setPull(distance);
				setDragging(down);
			},
			onRelease: () => {
				blocked.current = true;
				setRefreshing(true);
				setPull(PULL_THRESHOLD);
				refresh.current().finally(() => {
					setRefreshing(false);
					setPull(0);
				});
			},
		});
		return () => {
			unwatch();
			root.style.overscrollBehaviorY = before;
		};
	}, []);

	return (
		<div
			className="pointer-events-none absolute inset-x-0 top-0 z-30 flex justify-center"
			data-pull-refresh=""
		>
			<span
				aria-hidden="true"
				className={cn(
					"grid size-9 place-items-center rounded-full bg-background text-foreground/70 shadow-black/10 shadow-md ring-1 ring-foreground/10",
					!dragging &&
						"transition-[translate,opacity] duration-200 motion-reduce:transition-none"
				)}
				style={{
					opacity: Math.min(1, pull / PULL_THRESHOLD),
					translate: `0 ${pull - HIDDEN_OFFSET}px`,
				}}
			>
				<SpinSettle className="size-4" spinning={refreshing}>
					<RefreshCwIcon
						style={
							refreshing
								? undefined
								: { rotate: `${(pull / PULL_THRESHOLD) * 270}deg` }
						}
					/>
				</SpinSettle>
			</span>
			<span className="sr-only" role="status">
				{refreshing ? "Refreshing the feed" : ""}
			</span>
		</div>
	);
}
