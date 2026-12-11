"use client";

import type { RefObject } from "react";
import { useEffect, useRef } from "react";

import { MAIN_CONTENT_ID } from "@/lib/a11y";

/** The element that last received focus (tracked once per page). */
let lastFocused: Element | null = null;
let tracking = false;
function trackFocus() {
	if (tracking || typeof document === "undefined") {
		return;
	}
	tracking = true;
	document.addEventListener(
		"focusin",
		(e) => {
			lastFocused = e.target instanceof Element ? e.target : null;
		},
		true
	);
}

/**
 * Pure decision (unit-tested): move focus when it has fallen back to <body>
 * because the element that held it was removed from the document.
 */
export function focusWasLost(
	active: Element | null,
	body: Element,
	last: Element | null
): boolean {
	const onBody = active === null || active === body;
	return onBody && last !== null && !last.isConnected;
}

/**
 * When `key` changes (not on mount) and the focused control was replaced or
 * unmounted by that change (Ban → Unban, a composer closing, an offer leaving
 * the list), move focus to `target` on purpose instead of leaving it on
 * <body> (WCAG 2.4.3). Focus the user moved elsewhere, or a page that never
 * had focus, is left alone.
 */
export function useRefocusOnChange(
	key: unknown,
	target: RefObject<HTMLElement | null> | (() => HTMLElement | null | undefined)
): void {
	const previous = useRef(key);
	const targetRef = useRef(target);
	targetRef.current = target;
	useEffect(() => {
		trackFocus();
	}, []);
	useEffect(() => {
		if (Object.is(previous.current, key)) {
			return;
		}
		previous.current = key;
		const delays = [0, 300, 1000, 2500, 5000];
		const attempt = (last: boolean) => {
			if (!focusWasLost(document.activeElement, document.body, lastFocused)) {
				return;
			}
			const t = targetRef.current;
			const el = typeof t === "function" ? t() : t.current;
			// The target may still be loading (a disabled composer) or a closing
			// dialog may hand focus back to its removed trigger after its exit
			// transition: retry for a few seconds; only the last attempt falls
			// back to the page's <main>.
			(
				el ??
				(last
					? document.querySelector<HTMLElement>(`#${MAIN_CONTENT_ID}`)
					: null)
			)?.focus();
		};
		const timers = delays.map((ms, i) =>
			window.setTimeout(() => attempt(i === delays.length - 1), ms)
		);
		return () => {
			for (const t of timers) {
				window.clearTimeout(t);
			}
		};
	}, [key]);
}
