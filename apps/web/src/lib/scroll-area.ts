/** The nearest box that scrolls the element, or null for the window. */
export function scrollArea(element: HTMLElement): HTMLElement | null {
	for (let box = element.parentElement; box; box = box.parentElement) {
		const { overflowY } = getComputedStyle(box);
		if (
			(overflowY === "auto" || overflowY === "scroll") &&
			box.scrollHeight > box.clientHeight
		) {
			return box;
		}
	}
	return null;
}

/** The parts of an IntersectionObserverEntry that `nearsEnd` reads. */
export interface SentinelEntry {
	boundingClientRect: { top: number };
	isIntersecting: boolean;
}

/**
 * The reader is coming up to the end of a list: its sentinel is within the
 * preload margin and still at or below the top of the visible area
 * (`viewTop`, the top of the scroll area, 0 for the window). A reader who
 * has already scrolled past the list, into the footer, gets no new page on
 * their own: scroll anchoring would keep them in the footer while the list
 * grew above them, so it would load page after page. The "More" link under
 * the list stays for them.
 */
export function nearsEnd(entry: SentinelEntry, viewTop = 0): boolean {
	return entry.isIntersecting && entry.boundingClientRect.top >= viewTop;
}

/** The top edge of the visible area of `root`, the window when null. */
export function viewTopOf(root: HTMLElement | null): number {
	return root ? root.getBoundingClientRect().top : 0;
}
