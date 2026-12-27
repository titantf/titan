/*
 * The on-screen keyboard of a phone or a tablet. It lies over the page and
 * tells nobody: only the visual viewport gets shorter. A drawer at the bottom
 * of the screen (bottom-sheet.tsx, drawer-grip.tsx) reads here how much of it
 * is covered, and moves up onto the keyboard.
 */

/** A keyboard is up when it covers more than this (px). */
export const KEYBOARD_MIN = 80;

export interface Viewport {
	/** Height of the part of the page that shows (px). */
	height: number;
	/** How much of the window the on-screen keyboard covers (px). */
	keyboard: number;
}

export function readViewport(): Viewport {
	const vv = window.visualViewport;
	if (!vv) {
		return { height: window.innerHeight, keyboard: 0 };
	}
	return {
		height: Math.round(vv.height),
		keyboard: Math.max(
			0,
			Math.round(window.innerHeight - vv.height - vv.offsetTop)
		),
	};
}

/** Calls `update` when the visible part changes; the answer stops it. */
export function watchViewport(update: () => void): () => void {
	const vv = window.visualViewport;
	vv?.addEventListener("resize", update);
	vv?.addEventListener("scroll", update);
	window.addEventListener("resize", update);
	return () => {
		vv?.removeEventListener("resize", update);
		vv?.removeEventListener("scroll", update);
		window.removeEventListener("resize", update);
	};
}
