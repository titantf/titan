"use client";

import {
	type PointerEvent as ReactPointerEvent,
	type RefObject,
	useEffect,
	useRef,
	useState,
} from "react";

import { dropIndex } from "@/lib/drop-index";

/** This close to the list's edge (px), holding a row scrolls it. */
const EDGE = 44;
/** Fastest edge scroll, px per frame. */
const EDGE_SPEED = 9;
/** A row may be pulled this far (px) past the first and last one. */
const SLACK = 10;

export interface RowDrag {
	/** How far the row has moved, in px. */
	dy: number;
	id: string;
	/** The landing line's height in the list; null where the row already is. */
	line: number | null;
}

/** What the page of `box` scrolls in: an area of the window, else the window. */
function pageScroller(box: HTMLElement): Element | null {
	let area = box.parentElement;
	while (area && area !== document.body) {
		if (
			area.scrollHeight > area.clientHeight &&
			["auto", "scroll"].includes(getComputedStyle(area).overflowY)
		) {
			return area;
		}
		area = area.parentElement;
	}
	return document.scrollingElement;
}

/** Where a scroller's edges are on the screen. */
const edgesOf = (scroller: Element) =>
	scroller === document.scrollingElement
		? { bottom: window.innerHeight, top: 0 }
		: scroller.getBoundingClientRect();

/**
 * Drag to reorder a list of `[data-row]` elements by a grip. The list scrolls
 * by itself near the edges of its `[data-row-scroll]` box (or sheet body), so a
 * long menu in a half-height phone sheet can be dragged from end to end. With
 * `page`, a list without such a box scrolls the page.
 */
export function useRowDrag(
	list: RefObject<HTMLElement | null>,
	ids: readonly string[],
	onDrop: (id: string, to: number) => void,
	page = false
) {
	const [drag, setDrag] = useState<RowDrag | null>(null);
	const abort = useRef<(() => void) | null>(null);
	useEffect(() => () => abort.current?.(), []);

	const start = (id: string) => (event: ReactPointerEvent<HTMLElement>) => {
		const box = list.current;
		const from = ids.indexOf(id);
		if (event.button !== 0 || !box || from < 0) {
			return;
		}
		event.preventDefault();
		abort.current?.();
		const grip: HTMLElement = event.currentTarget;
		grip.setPointerCapture(event.pointerId);
		grip.focus({ preventScroll: true });

		const origin = box.getBoundingClientRect().top;
		// The rows of a list inside a row belong to that list.
		const rows = [...box.querySelectorAll<HTMLElement>("[data-row]")]
			.filter(
				(row) => !box.contains(row.parentElement?.closest("[data-row]") ?? null)
			)
			.map((row) => {
				const rect = row.getBoundingClientRect();
				return { bottom: rect.bottom - origin, top: rect.top - origin };
			});
		const own = rows[from];
		const [first] = rows;
		const last = rows.at(-1);
		if (!(own && first && last)) {
			return;
		}
		const middle = (own.top + own.bottom) / 2;
		const others = rows
			.filter((_, i) => i !== from)
			.map((row) => (row.top + row.bottom) / 2);
		const scroller =
			box.closest("[data-row-scroll], [data-sheet-body]") ??
			(page ? pageScroller(box) : null);
		// Measured from the list, not the window, so scrolling it counts too.
		const grabbed = event.clientY - origin;
		let pointerY = event.clientY;
		let to = from;

		const update = () => {
			const at = pointerY - box.getBoundingClientRect().top;
			const dy = Math.min(
				last.bottom - own.bottom + SLACK,
				Math.max(first.top - own.top - SLACK, at - grabbed)
			);
			to = dropIndex(others, middle + dy);
			const landing = rows[to];
			let line: number | null = null;
			if (landing && to !== from) {
				line = to < from ? landing.top : landing.bottom;
			}
			setDrag({ dy, id, line });
		};

		let frame = 0;
		const edgeScroll = () => {
			frame = requestAnimationFrame(edgeScroll);
			if (!scroller) {
				return;
			}
			const rect = edgesOf(scroller);
			const over =
				Math.max(0, pointerY - (rect.bottom - EDGE)) -
				Math.max(0, rect.top + EDGE - pointerY);
			const before = scroller.scrollTop;
			scroller.scrollTop +=
				(Math.max(-EDGE, Math.min(EDGE, over)) / EDGE) * EDGE_SPEED;
			if (scroller.scrollTop !== before) {
				update();
			}
		};
		frame = requestAnimationFrame(edgeScroll);

		const listening = new AbortController();
		const { signal } = listening;
		const stop = () => {
			listening.abort();
			cancelAnimationFrame(frame);
			abort.current = null;
			setDrag(null);
		};
		abort.current = stop;
		grip.addEventListener(
			"pointermove",
			(e) => {
				pointerY = e.clientY;
				update();
			},
			{ signal }
		);
		grip.addEventListener("pointercancel", stop, { signal });
		grip.addEventListener(
			"pointerup",
			() => {
				stop();
				if (to !== from) {
					onDrop(id, to);
				}
			},
			{ signal }
		);
	};

	return { drag, start };
}
