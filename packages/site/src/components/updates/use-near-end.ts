"use client";

import { type RefObject, useEffect } from "react";

/** How far below the screen the next page starts loading. */
const AHEAD = "900px";

/**
 * The reader asked for a part of the page below the list (`#request` on the
 * maps page). The list must not grow above it: some phones do not keep the
 * reader's place then, and that part would leave the screen.
 */
function askedForBelow(end: HTMLElement): boolean {
	const target = document.querySelector(":target");
	if (!target) {
		return false;
	}
	const place = end.compareDocumentPosition(target);
	return place === Node.DOCUMENT_POSITION_FOLLOWING;
}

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
				if (
					entries.some((entry) => entry.isIntersecting) &&
					!askedForBelow(node)
				) {
					load();
				}
			},
			{ rootMargin: `0px 0px ${AHEAD} 0px` }
		);
		observer.observe(node);
		return () => observer.disconnect();
	}, [canLoad, end, load]);
}
