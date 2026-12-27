"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";

import { cameBack } from "./use-list-restore";

/*
 * What was typed in the search field of a list is there again after Back,
 * Forward and a reload (#2136), like the list's spot (use-list-restore.ts). A
 * plain link to the page starts with an empty field. It is kept for this tab
 * only, and never saved for the next visit.
 */

const STORE_PREFIX = "titan:typed:";

/** Set once such a list has left the screen: a reload is over by then. */
let moved = false;

/** True on the page the tab itself loaded again, and not on a later one. */
function loadedAgain(): boolean {
	const nav = performance.getEntriesByType("navigation")[0] as
		| PerformanceNavigationTiming
		| undefined;
	return (
		!moved &&
		(nav?.type === "reload" || nav?.type === "back_forward") &&
		new URL(nav.name).pathname === window.location.pathname
	);
}

const storeKey = (id: string) =>
	`${STORE_PREFIX}${window.location.pathname}#${id}`;

/**
 * The text a search field starts with. A fresh visit (`back` false) starts
 * empty and forgets the old text: kept, a later Back to this visit would
 * bring back a search the viewer did not make in it.
 */
export function startText(key: string, back: boolean): string {
	try {
		if (back) {
			return window.sessionStorage.getItem(key) ?? "";
		}
		window.sessionStorage.removeItem(key);
	} catch {
		// Storage is blocked: the field starts empty.
	}
	return "";
}

/** A search field's text; `id` tells two fields on one page apart. */
export function useKeptText(id: string): [string, (text: string) => void] {
	const [text, setText] = useState("");
	/** The field whose start is decided: React runs the effect twice in dev. */
	const started = useRef<string | null>(null);

	// Before the first paint, so the whole list does not flash by.
	useLayoutEffect(() => {
		if (started.current !== id) {
			started.current = id;
			setText(startText(storeKey(id), loadedAgain() || cameBack()));
		}
		return () => {
			moved = true;
		};
	}, [id]);

	const change = useCallback(
		(next: string) => {
			setText(next);
			try {
				window.sessionStorage.setItem(storeKey(id), next);
			} catch {
				// Storage is blocked or full: the text holds for this visit.
			}
		},
		[id]
	);
	return [text, change];
}
