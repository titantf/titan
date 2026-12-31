import { type RefObject, useEffect } from "react";

/** The lit one: a link to this page, or the open tab of a tab list. */
const LIT = '[aria-current="page"], [role="tab"][aria-selected="true"]';

/** The widest fade at an edge of the bar, in px (scroll-fade.css). */
const EDGE_FADE = 32;

/**
 * A bar wider than its box scrolls sideways (phones): the lit tab is
 * scrolled into view on load (sideways only; the page itself never moves),
 * also when it only sits under the fade of an edge.
 * Its edges fade while more tabs wait past them through the shared scroll
 * fade (#1120, packages/ui/src/styles/scroll-fade.css). The observer hands
 * over both places after the browser's own layout: asked for here, on a page
 * that still draws, they made it lay out everything one more time (#1459).
 */
export function useLitTabInView(
	ref: RefObject<HTMLElement | null>,
	active: string
) {
	useEffect(() => {
		const el = ref.current;
		const lit = active && el?.querySelector(LIT);
		if (!(el && lit) || typeof IntersectionObserver === "undefined") {
			return;
		}
		const observer = new IntersectionObserver(
			([seen]) => {
				observer.disconnect();
				const box = seen?.rootBounds;
				const tab = seen?.boundingClientRect;
				if (
					box &&
					tab &&
					(tab.left < box.left + EDGE_FADE || tab.right > box.right - EDGE_FADE)
				) {
					el.scrollLeft += tab.left - box.left - (box.width - tab.width) / 2;
				}
			},
			{ root: el }
		);
		observer.observe(lit);
		return () => observer.disconnect();
	}, [ref, active]);
}
