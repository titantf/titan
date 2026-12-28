import { type RefObject, useEffect, useState } from "react";

/** The space between two tabs (`gap-1`). */
const GAP = 4;
/** What the More button takes until it has been on screen once. */
const MORE_WIDTH = 76;

/**
 * Which tabs stand in a bar of `box` pixels, by their place in the row: all of
 * them, or as many from the start as leave room for the More button. The open
 * tab is always one of them: it takes the last place.
 */
export function fitTabs({
	active,
	box,
	more,
	widths,
}: {
	/** The open tab's place, or -1. */
	active: number;
	box: number;
	more: number;
	widths: readonly number[];
}): Set<number> {
	const every = new Set(widths.keys());
	const all = widths.reduce((sum, width) => sum + width + GAP, -GAP);
	if (all <= box) {
		return every;
	}
	const fits = new Set<number>();
	const own = active < 0 ? 0 : (widths[active] ?? 0) + GAP;
	let left = box - more - own;
	for (const [index, width] of widths.entries()) {
		if (index !== active) {
			left -= width + GAP;
		}
		if (left < 0) {
			break;
		}
		fits.add(index);
	}
	if (active >= 0) {
		fits.add(active);
	}
	return fits;
}

interface Sizes {
	box: number;
	more: number;
	tabs: Record<string, number>;
}

/** The sizes after these changes. */
function measured(
	before: Sizes | null,
	bar: HTMLElement,
	entries: readonly ResizeObserverEntry[]
): Sizes {
	const next: Sizes = {
		box: before?.box ?? 0,
		more: before?.more ?? MORE_WIDTH,
		tabs: { ...before?.tabs },
	};
	for (const { borderBoxSize, target } of entries) {
		const width = borderBoxSize[0]?.inlineSize ?? 0;
		const href = target.getAttribute("href");
		if (width === 0) {
			// Put away: it keeps the width it had.
		} else if (target === bar) {
			next.box = width;
		} else if (href) {
			next.tabs[href] = width;
		} else {
			next.more = width;
		}
	}
	return next;
}

/**
 * The addresses of the tabs that do not fit (#3638), measured after the
 * browser's own layout, so it never lays the page out a second time. Tabs
 * already put away keep the width they had. Nothing until it was measured,
 * and nothing when the bar has no More button.
 */
export function useTabsPutAway(
	bar: RefObject<HTMLElement | null>,
	hrefs: readonly string[],
	active: string,
	on: boolean
): ReadonlySet<string> {
	const [sizes, setSizes] = useState<Sizes | null>(null);
	const key = hrefs.join(" ");
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new list of tabs has new links to measure
	useEffect(() => {
		const el = bar.current;
		if (!(on && el) || typeof ResizeObserver === "undefined") {
			return;
		}
		const observer = new ResizeObserver((entries) =>
			setSizes((before) => measured(before, el, entries))
		);
		observer.observe(el);
		for (const part of el.querySelectorAll("nav > a, [data-more-tabs]")) {
			observer.observe(part);
		}
		return () => observer.disconnect();
	}, [bar, key, on]);
	if (!sizes || hrefs.some((href) => !sizes.tabs[href])) {
		return new Set();
	}
	const shown = fitTabs({
		active: hrefs.indexOf(active),
		box: sizes.box,
		more: sizes.more,
		widths: hrefs.map((href) => sizes.tabs[href] ?? 0),
	});
	return new Set(hrefs.filter((_, index) => !shown.has(index)));
}
