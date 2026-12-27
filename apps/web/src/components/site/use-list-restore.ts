"use client";

import { useEffect, useRef } from "react";

/**
 * Back and Forward land on the same spot of an endless list (#873).
 *
 * While the list is on screen its scroll position and the number of pages
 * loaded are kept per address in sessionStorage. When the viewer comes back
 * to that address with Back or Forward, the list loads the same number of
 * pages again (none when the query cache still has them) and then scrolls to
 * where they were. A plain link to the list always starts at the top, and the
 * spot of an earlier visit is forgotten then.
 */

const STORE_PREFIX = "titan:list:";
/** A list never reloads more than this many pages to find the old spot. */
const MAX_PAGES = 20;
/** How long after a Back/Forward the list may still restore. */
const POP_WINDOW_MS = 4000;

interface Saved {
	pages: number;
	y: number;
}

let poppedAt = 0;
let firstLoadUsed = false;
if (typeof window !== "undefined") {
	window.addEventListener("popstate", () => {
		poppedAt = Date.now();
	});
}

/** True when this page view came from Back or Forward. */
export function cameBack(): boolean {
	// The router's popstate listener is older than the one above, and it draws a
	// page it still has at once: the list is there while the event still runs.
	if (window.event?.type === "popstate") {
		return true;
	}
	if (Date.now() - poppedAt < POP_WINDOW_MS) {
		return true;
	}
	if (firstLoadUsed) {
		return false;
	}
	// A full page load from Back/Forward (the tab was closed or reloaded).
	firstLoadUsed = true;
	const nav = performance.getEntriesByType("navigation")[0] as
		| PerformanceNavigationTiming
		| undefined;
	return nav?.type === "back_forward";
}

const storeKey = (id: string) =>
	`${STORE_PREFIX}${window.location.pathname}${window.location.search}#${id}`;

function read(key: string): Saved | null {
	try {
		const raw = window.sessionStorage.getItem(key);
		if (!raw) {
			return null;
		}
		const saved = JSON.parse(raw) as Partial<Saved>;
		if (typeof saved.y !== "number" || typeof saved.pages !== "number") {
			return null;
		}
		return { pages: saved.pages, y: saved.y };
	} catch {
		return null;
	}
}

function write(key: string, saved: Saved) {
	try {
		window.sessionStorage.setItem(key, JSON.stringify(saved));
	} catch {
		// Storage full or blocked: Back just starts at the top.
	}
}

/**
 * The spot a list goes back to, or null to start at the top. A fresh visit
 * (`back` false) forgets the old spot: kept, a later Back to this visit would
 * jump to where an earlier one was left.
 */
export function startSpot(key: string, back: boolean): Saved | null {
	if (back) {
		return read(key);
	}
	try {
		window.sessionStorage.removeItem(key);
	} catch {
		// Storage is blocked: there is no old spot either.
	}
	return null;
}

/** The parts of an infinite query the restore needs. */
export interface RestorableList {
	data?: { pages: readonly unknown[] } | undefined;
	fetchNextPage: () => unknown;
	hasNextPage: boolean;
	isFetchingNextPage: boolean;
	isFetchNextPageError?: boolean;
}

/**
 * Keeps and restores one list's spot. `id` tells two lists on one address
 * apart; `enabled` false turns it off (a list inside a dialog).
 */
export function useListRestore(
	query: RestorableList,
	{ enabled = true, id = "list" }: { enabled?: boolean; id?: string } = {}
) {
	const pages = query.data?.pages.length ?? 0;
	const pagesRef = useRef(pages);
	pagesRef.current = pages;
	// The spot to go back to, while it is still being restored.
	const target = useRef<Saved | null | undefined>(undefined);

	// Decide once, on the first render with the list, whether to restore.
	useEffect(() => {
		if (!enabled || target.current !== undefined) {
			return;
		}
		target.current = startSpot(storeKey(id), cameBack());
	}, [enabled, id]);

	// Load pages until the old count is back, then scroll to the old spot.
	useEffect(() => {
		const goal = target.current;
		if (!(enabled && goal) || pages === 0) {
			return;
		}
		const want = Math.min(goal.pages, MAX_PAGES);
		if (pages < want && query.hasNextPage && !query.isFetchNextPageError) {
			if (!query.isFetchingNextPage) {
				query.fetchNextPage();
			}
			return;
		}
		if (query.isFetchingNextPage) {
			return;
		}
		const frame = window.requestAnimationFrame(() => {
			target.current = null;
			if (Math.abs(window.scrollY - goal.y) > 4) {
				window.scrollTo({ behavior: "auto", top: goal.y });
			}
		});
		return () => window.cancelAnimationFrame(frame);
	}, [enabled, pages, query]);

	// Keep the spot while the viewer scrolls (and as pages arrive).
	useEffect(() => {
		if (!enabled) {
			return;
		}
		let frame = 0;
		const save = () => {
			frame = 0;
			// Not while the old spot is still being restored.
			if (target.current || pagesRef.current === 0) {
				return;
			}
			// Read the address now: filters may have changed it since.
			write(storeKey(id), {
				pages: pagesRef.current,
				y: Math.round(window.scrollY),
			});
		};
		const onScroll = () => {
			if (!frame) {
				frame = window.requestAnimationFrame(save);
			}
		};
		window.addEventListener("scroll", onScroll, { passive: true });
		window.addEventListener("pagehide", save);
		return () => {
			if (frame) {
				window.cancelAnimationFrame(frame);
			}
			window.removeEventListener("scroll", onScroll);
			window.removeEventListener("pagehide", save);
		};
	}, [enabled, id]);

	// A new page loaded: keep the count too.
	useEffect(() => {
		if (!enabled || pages === 0 || target.current) {
			return;
		}
		const key = storeKey(id);
		const saved = read(key);
		if (saved) {
			write(key, { pages, y: saved.y });
			return;
		}
		// A new list: its place is read with the next frame, because reading it
		// here makes the browser lay the fresh page out one more time (#1459).
		const frame = window.requestAnimationFrame(() =>
			write(key, { pages, y: Math.round(window.scrollY) })
		);
		return () => window.cancelAnimationFrame(frame);
	}, [enabled, id, pages]);
}
