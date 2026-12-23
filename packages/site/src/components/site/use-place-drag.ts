"use client";

import {
	type PointerEvent as ReactPointerEvent,
	type RefObject,
	useEffect,
	useRef,
	useState,
} from "react";

import {
	type Fits,
	type Landing,
	type PlaceRow,
	type PlaceSlot,
	type RowBox,
	slotAt,
} from "./place-slots";

/** This close to the list's edge (px), holding a row scrolls it. */
const EDGE = 44;
/** Fastest edge scroll, px per frame. */
const EDGE_SPEED = 9;
/** A row may be pulled this far (px) past the list's ends. */
const SLACK = 10;
/** A press that moves less than this (px) is a click, not a drag. */
const START = 3;

export interface PlaceDrag {
	/** How far the row has moved, in px. */
	dy: number;
	id: string;
	/** Where it lands; null leaves it where it is. */
	landing: Landing | null;
}

/**
 * Drag a row of the Customise list (place-list.tsx) to any spot, over the
 * headings between the menus too. With a mouse the whole row moves, with a
 * finger its grip does, so the list still scrolls under a thumb. Near the
 * edges of its `[data-row-scroll]` box (or sheet body) the list scrolls on.
 */
export function usePlaceDrag(
	list: RefObject<HTMLElement | null>,
	rows: readonly PlaceRow[],
	fits: Fits,
	onDrop: (id: string, slot: PlaceSlot) => void
) {
	const [drag, setDrag] = useState<PlaceDrag | null>(null);
	const abort = useRef<(() => void) | null>(null);
	useEffect(() => () => abort.current?.(), []);

	const start = (id: string) => (event: ReactPointerEvent<HTMLElement>) => {
		const box = list.current;
		const row = event.currentTarget;
		const grip = row.querySelector<HTMLElement>("[data-grip]");
		const pressed = (event.target as Element).closest("button");
		const byGrip = pressed === grip;
		if (
			event.button !== 0 ||
			!(box && grip) ||
			(pressed && !byGrip) ||
			(!byGrip && event.pointerType !== "mouse")
		) {
			return;
		}
		event.preventDefault();
		abort.current?.();
		grip.setPointerCapture(event.pointerId);
		grip.focus({ preventScroll: true });

		// Measured from the list, not the window, so scrolling it counts too.
		const frameBox = box.getBoundingClientRect();
		const origin = frameBox.top;
		const measure = (element: Element): RowBox => {
			const rect = element.getBoundingClientRect();
			return { bottom: rect.bottom - origin, top: rect.top - origin };
		};
		const boxes = new Map<string, RowBox>();
		for (const element of box.querySelectorAll<HTMLElement>(
			"[data-row], [data-heading]"
		)) {
			const { heading, row: key = "" } = element.dataset;
			boxes.set(heading ? `#${heading}` : key, measure(element));
		}
		// An open submenu moves with its pages.
		const own = measure(row.closest("li") ?? row);
		boxes.set(id, own);

		const scroller = box.closest<HTMLElement>(
			"[data-row-scroll], [data-sheet-body]"
		);
		const grabbed = event.clientY - origin;
		let pointerY = event.clientY;
		let landing: Landing | null = null;
		let moving = false;

		const update = () => {
			const at = pointerY - box.getBoundingClientRect().top;
			moving ||= Math.abs(at - grabbed) >= START;
			if (!moving) {
				return;
			}
			const dy = Math.min(
				frameBox.height - own.bottom + SLACK,
				Math.max(-own.top - SLACK, at - grabbed)
			);
			landing = slotAt(rows, boxes, id, grabbed + dy, fits);
			setDrag({ dy, id, landing });
		};

		let frame = 0;
		const edgeScroll = () => {
			frame = requestAnimationFrame(edgeScroll);
			if (!(scroller && moving)) {
				return;
			}
			const rect = scroller.getBoundingClientRect();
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
				if (landing) {
					onDrop(id, landing.slot);
				}
			},
			{ signal }
		);
	};

	return { drag, start };
}
