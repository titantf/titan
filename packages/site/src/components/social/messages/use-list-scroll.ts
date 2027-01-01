"use client";

import { useLayoutEffect, useRef, useState } from "react";

import { scrollBehavior } from "@/lib/a11y";

import {
	arrivedSince,
	type ListLine,
	type Place,
	placeOf,
	sentSince,
	showsJump,
} from "./list-scroll";

/**
 * Keeps a conversation's list where the reader is, but goes to the newest
 * message when they write one, and says when to show the way down. `lines`:
 * newest first.
 */
export function useListScroll(lines: readonly ListLine[]) {
	const scroller = useRef<HTMLElement>(null);
	const newest = lines[0]?.id;
	const [place, setPlace] = useState<Place>("newest");
	/** The newest message when the reader was last at the end of the list. */
	const [seen, setSeen] = useState(newest);
	if (place === "newest" && seen !== newest) {
		setSeen(newest);
	}

	const drawn = useRef(newest);
	useLayoutEffect(() => {
		const before = drawn.current;
		drawn.current = lines[0]?.id;
		if (scroller.current && sentSince(lines, before)) {
			scroller.current.scrollTop = 0;
		}
	}, [lines]);

	const count = arrivedSince(lines, seen);
	return {
		count,
		onScroll: () => {
			if (scroller.current) {
				setPlace(placeOf(scroller.current.scrollTop));
			}
		},
		scroller,
		showJump: showsJump(place, count),
		toNewest: () =>
			scroller.current?.scrollTo({ behavior: scrollBehavior(), top: 0 }),
	};
}
