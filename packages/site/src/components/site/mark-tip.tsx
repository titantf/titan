"use client";

import { lazy, Suspense, useEffect, useRef, useState } from "react";

import { optionalPart } from "@/lib/optional-part";

// Loaded by the first tip somebody opens, never with the page.
const MarkTipPopup = lazy(async () => ({
	default: await optionalPart(
		import("./mark-tip-popup").then((m) => m.default)
	),
}));

const OPEN_DELAY_MS = 300;

/**
 * Says why a mark is there (#1869), in a tip over it, while the player points
 * at the link or button that carries the mark or reaches it with the keyboard.
 * Goes inside the mark. Screen readers get the same words from the row's
 * name, so the tip is a picture for them.
 */
export function MarkTip({ words }: { words: string }) {
	const ref = useRef<HTMLSpanElement>(null);
	const [anchor, setAnchor] = useState<HTMLElement | null>(null);
	useEffect(() => {
		const mark = ref.current?.parentElement;
		if (!mark) {
			return;
		}
		const host = mark.closest<HTMLElement>("a, button") ?? mark;
		const listeners = new AbortController();
		const { signal } = listeners;
		let timer: ReturnType<typeof setTimeout> | undefined;
		// One look of the rail hides the badge the other one shows.
		const open = () => {
			if (mark.getClientRects().length > 0) {
				setAnchor(mark);
			}
		};
		const close = () => {
			clearTimeout(timer);
			setAnchor(null);
		};
		host.addEventListener(
			"pointerenter",
			(event) => {
				if (event.pointerType === "mouse") {
					clearTimeout(timer);
					timer = setTimeout(open, OPEN_DELAY_MS);
				}
			},
			{ signal }
		);
		host.addEventListener(
			"focusin",
			() => {
				if (host.matches(":focus-visible")) {
					open();
				}
			},
			{ signal }
		);
		host.addEventListener(
			"keydown",
			(event) => {
				if (event.key === "Escape") {
					close();
				}
			},
			{ signal }
		);
		for (const type of ["pointerleave", "focusout", "click"]) {
			host.addEventListener(type, close, { signal });
		}
		return () => {
			clearTimeout(timer);
			listeners.abort();
		};
	}, []);
	return (
		<span aria-hidden="true" hidden ref={ref}>
			{anchor ? (
				<Suspense fallback={null}>
					<MarkTipPopup anchor={anchor} words={words} />
				</Suspense>
			) : null}
		</span>
	);
}
