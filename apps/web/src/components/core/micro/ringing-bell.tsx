"use client";

import { cn } from "@hype/ui/lib/utils";
import { useState } from "react";

/**
 * Counts each time `count` goes up after the first render, so a new value
 * can restart an animation through `key` or a data attribute.
 */
export function useRises(count: number): number {
	const [seen, setSeen] = useState({ count, rises: 0 });
	if (count !== seen.count) {
		const next = {
			count,
			rises: count > seen.count ? seen.rises + 1 : seen.rises,
		};
		setSeen(next);
		return next.rises;
	}
	return seen.rises;
}

/**
 * The notification bell. It swings on its hook when a new notification
 * arrives (the unread count goes up), and gives a smaller swing on hover of
 * the nearest `.group`. The clapper swings a beat behind the bell. Styles:
 * `.bell` in index.css. Reduced motion: it stays still.
 */
export function RingingBell({
	unread,
	className,
	strokeWidth = 2,
}: {
	unread: number;
	className?: string;
	strokeWidth?: number;
}) {
	const rises = useRises(unread);
	// Two names that alternate, so each arrival restarts the ring.
	let ring: "a" | "b" | undefined;
	if (rises > 0) {
		ring = rises % 2 === 1 ? "a" : "b";
	}
	return (
		<svg
			aria-hidden="true"
			className={cn("bell", className)}
			data-ring={ring}
			fill="none"
			stroke="currentColor"
			strokeLinecap="round"
			strokeLinejoin="round"
			strokeWidth={strokeWidth}
			viewBox="0 0 24 24"
			xmlns="http://www.w3.org/2000/svg"
		>
			<g className="bell-body">
				<path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326" />
			</g>
			<path className="bell-clapper" d="M10.268 21a2 2 0 0 0 3.464 0" />
		</svg>
	);
}
