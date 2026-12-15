"use client";

import { type RefObject, useEffect } from "react";

/** How far below the screen the next page starts loading. */
const AHEAD = "900px";

/**
 * Calls `load` when `end` comes within reach of the screen, while `canLoad`
 * holds. A list that keeps going (the updates timeline, the event history)
 * sets `canLoad` false while a page loads or after a failed load, so a broken
 * connection waits for the retry button instead of looping.
 */
export function useNearEnd(
	end: RefObject<HTMLElement | null>,
	canLoad: boolean,
	load: () => unknown
) {
	useEffect(() => {
		const node = end.current;
		if (!(node && canLoad) || typeof IntersectionObserver === "undefined") {
			return;
		}
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) {
					load();
				}
			},
			{ rootMargin: `0px 0px ${AHEAD} 0px` }
		);
		observer.observe(node);
		return () => observer.disconnect();
	}, [canLoad, end, load]);
}
