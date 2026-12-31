"use client";

import { cn } from "@hype/ui/lib/utils";
import { type ReactNode, useLayoutEffect, useRef } from "react";

/** Rows on the page whose tags may wrap out of sight, refitted together. */
const rows = new Set<HTMLElement>();
/** The width each row has as far as we know, px. */
const known = new WeakMap<Element, number>();
/** Rows to fit before the browser paints its next frame. */
const due = new Set<HTMLElement>();
/** Rows far from the screen that are fitted once they come near it. */
const late = new WeakSet<Element>();
/** Rows on the screen, or less than one screen away from it. */
const near = new WeakSet<Element>();
let frame = 0;

/** More than one screen above or below what the reader sees. */
export const isFar = (
	{ bottom, top }: Pick<DOMRect, "bottom" | "top">,
	screen: number
) => bottom < -screen || top > 2 * screen;

/**
 * The width of what shows on the name's line, or null when that is the whole
 * box. A tag that wrapped out of sight sits on another line, so it is left
 * out; a tag hidden on phones has no size.
 *
 * With a title or a birthday badge (`PlayerName` with `line`) the name has such
 * a box inside, let go in the same pass and so still as wide as the row: its
 * own shown width counts, and what stands after it counts when it fits there.
 */
export function shownWidth(
	box: HTMLElement,
	whole = box.getBoundingClientRect()
): number | null {
	const name = box.querySelector<HTMLElement>("[data-name-text]");
	if (!name || whole.width === 0) {
		return null;
	}
	const line = name.getBoundingClientRect();
	const inner = name.querySelector<HTMLElement>("[data-shown-width]");
	const own = inner && shownWidth(inner);
	const held = inner !== null && own !== null;
	let right = held ? inner.getBoundingClientRect().left + own : line.right;
	for (const tag of box.querySelectorAll<HTMLElement>("[data-name-tag]")) {
		if (held && inner.contains(tag)) {
			continue;
		}
		const r = tag.getBoundingClientRect();
		if (held) {
			if (right + r.width > whole.right) {
				break;
			}
			right += r.width;
		} else if (r.width > 0 && Math.abs(r.top - line.top) < 1) {
			right = Math.max(right, r.right);
		}
	}
	const shown = Math.ceil(right - whole.left);
	return shown < whole.width - 1 ? shown : null;
}

/**
 * Let every box take the room it can, then hold each to what it shows. All
 * writes, then all reads, then all writes: one layout for the whole list.
 * What each box ends up with is kept, so the observer can tell its own work
 * from a real change. A box far from the screen waits until it comes near.
 */
function refit(boxes: Iterable<HTMLElement>) {
	const list = [...boxes].filter((box) => box.isConnected);
	for (const box of list) {
		box.style.maxWidth = "";
	}
	const widths = list.map((box) => {
		const whole = box.getBoundingClientRect();
		const far = !near.has(box) && isFar(whole, window.innerHeight);
		if (far) {
			late.add(box);
		} else {
			late.delete(box);
		}
		const width = far ? null : shownWidth(box, whole);
		known.set(box, width ?? whole.width);
		return width;
	});
	for (const [i, box] of list.entries()) {
		const width = widths[i];
		if (typeof width === "number") {
			box.style.maxWidth = `${width}px`;
		}
	}
}

const refitDue = () => {
	frame = 0;
	const list = [...due];
	due.clear();
	refit(list);
};

const queue = (box: HTMLElement) => {
	due.add(box);
	if (!frame) {
		frame = requestAnimationFrame(refitDue);
	}
};

/** A row its list leaves undrawn until it comes near the screen. */
const LATE_ROW = "[data-late-row]";

/** Measured now, such a row would be laid out after all (#1459). */
export const waitsForSight = (
	box: Pick<Element, "closest">,
	isNear: boolean
): boolean => !isNear && box.closest(LATE_ROW) !== null;

/** A name just drawn, or drawn with something else in it. */
const queueDrawn = (box: HTMLElement) => {
	if (
		typeof IntersectionObserver !== "undefined" &&
		waitsForSight(box, near.has(box))
	) {
		late.add(box);
	} else {
		queue(box);
	}
};

/** Tells which rows are near the screen, without a layout of its own. */
let sight: IntersectionObserver | null = null;

/** Now when the reader may see it, else once it comes near the screen. */
const queueNear = (box: HTMLElement) => {
	if (!sight || near.has(box)) {
		queue(box);
	} else {
		late.add(box);
	}
};

const queueAll = () => {
	for (const box of rows) {
		queueNear(box);
	}
};

const moved = (changes: IntersectionObserverEntry[]) => {
	for (const { isIntersecting, target } of changes) {
		if (!isIntersecting) {
			near.delete(target);
			continue;
		}
		near.add(target);
		if (late.has(target)) {
			queue(target as HTMLElement);
		}
	}
};

/** A width the page did not know yet, by more than rounding. */
export const isNewWidth = (before: number | undefined, width: number) =>
	before === undefined || Math.abs(before - width) >= 1;

/**
 * A row that changes size (its time label, a drawer) is refitted too, and only
 * that row. A row that just got the width it was held to is left alone.
 */
let observer: ResizeObserver | null = null;

const resized = (changes: ResizeObserverEntry[]) => {
	for (const { borderBoxSize, target } of changes) {
		const width = borderBoxSize[0]?.inlineSize ?? 0;
		if (isNewWidth(known.get(target), width)) {
			queueNear(target as HTMLElement);
		}
		known.set(target, width);
	}
};

/**
 * The one-line box of a tagged name in a list row (`TaggedName`). A tag that
 * does not fit wraps out of sight, but a wrapped box keeps the full width of
 * the row, so a nameplate behind it ran on empty past the name (#698). Before
 * the page is painted, the box is held to the width of what shows. It is
 * measured again when what it shows changes, when the window or the box
 * changes size, or the fonts arrive.
 *
 * Measuring makes the browser lay out the page at once, and a board comes in
 * many parts. So all the rows drawn since the last frame are measured
 * together, one time, and a row drawn again with the same content is not
 * (#1459).
 *
 * `transition-none`: reduced motion and the low performance mode give every
 * element a 0.01 ms transition, on all properties unless it names its own. The
 * width read right after the hold is let go was then still the old one, so the
 * box jumped between its two widths on every frame, for ever (#1822).
 */
export function ShownWidth({
	children,
	className,
}: {
	children: ReactNode;
	className?: string;
}) {
	const ref = useRef<HTMLSpanElement>(null);
	const drawn = useRef("");
	useLayoutEffect(() => {
		// Held to its old width, a row does not change size with its content.
		const now = ref.current?.innerHTML ?? "";
		if (ref.current && drawn.current !== now) {
			drawn.current = now;
			queueDrawn(ref.current);
		}
	});
	useLayoutEffect(() => {
		const box = ref.current;
		if (!box) {
			return;
		}
		queueDrawn(box);
		rows.add(box);
		if (rows.size === 1) {
			window.addEventListener("resize", queueAll);
			document.fonts?.addEventListener("loadingdone", queueAll);
		}
		if (!observer && typeof ResizeObserver !== "undefined") {
			observer = new ResizeObserver(resized);
		}
		observer?.observe(box);
		if (!sight && typeof IntersectionObserver !== "undefined") {
			sight = new IntersectionObserver(moved, { rootMargin: "100% 0px" });
		}
		sight?.observe(box);
		return () => {
			rows.delete(box);
			due.delete(box);
			near.delete(box);
			observer?.unobserve(box);
			sight?.unobserve(box);
			if (rows.size === 0) {
				window.removeEventListener("resize", queueAll);
				document.fonts?.removeEventListener("loadingdone", queueAll);
			}
		};
	}, []);
	return (
		<span
			className={cn("transition-none", className)}
			data-shown-width=""
			ref={ref}
		>
			{children}
		</span>
	);
}
