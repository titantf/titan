// Keeps a row of a list where it is while the list changes above it (#6991):
// pages that come in, pictures that load. Browsers do so only in part.
import { scrollArea } from "@/lib/scroll-area";

/** What a reader does to move the list themselves. */
const INPUTS = ["keydown", "pointerdown", "touchstart", "wheel"] as const;

/** Where a jump brings the row: under the bar (its scroll margin). */
export function jumpTop(row: HTMLElement): number {
	const top = scrollArea(row)?.getBoundingClientRect().top ?? 0;
	return top + Number.parseFloat(getComputedStyle(row).scrollMarginTop || "0");
}

/**
 * Brings the row that `find` answers to `top` and keeps it there, until the
 * reader scrolls or the returned function is called.
 */
export function holdPlace(
	list: HTMLElement,
	find: () => HTMLElement | undefined,
	top: number
): () => void {
	const settle = () => {
		const row = find();
		const off = row ? row.getBoundingClientRect().top - top : 0;
		if (row && Math.abs(off) >= 1) {
			const area = scrollArea(row) ?? window;
			area.scrollBy({ behavior: "instant", top: off });
		}
	};
	const sizes = new ResizeObserver(settle);
	const stop = () => {
		sizes.disconnect();
		for (const input of INPUTS) {
			window.removeEventListener(input, stop, true);
		}
	};
	settle();
	sizes.observe(list);
	for (const input of INPUTS) {
		window.addEventListener(input, stop, { capture: true, passive: true });
	}
	return stop;
}
