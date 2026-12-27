"use client";

import {
	startTransition,
	useCallback,
	useEffect,
	useMemo,
	useState,
} from "react";
import type { Entry } from "@/components/chat/message-groups";
import {
	drawMore,
	drawnLines,
	firstDraw,
	linesThatFit,
	NONE_WAITING,
	newestOnly,
	type Waiting,
} from "./drawn-lines";

/**
 * The lines of an open channel that are on the page: about one screen first,
 * then the rest in small steps that give way to a tap or a key press
 * (drawn-lines.ts). `above` and `below` count the lines still to come.
 */
export function useDrawnLines(lines: Entry[]) {
	// Null until the channel has lines.
	const [waiting, setWaiting] = useState<Waiting | null>(null);
	if (waiting === null && lines.length > 0) {
		setWaiting(firstDraw(lines, linesThatFit(window.innerHeight)));
	}
	const { above, below } = waiting ?? NONE_WAITING;

	const filling = above > 0 || below > 0;

	useEffect(() => {
		if (!filling) {
			return;
		}
		// After the browser has shown the last step.
		const timer = setTimeout(() =>
			startTransition(() => setWaiting(drawMore({ above, below })))
		);
		return () => clearTimeout(timer);
	}, [above, below, filling]);

	/** Go to the newest lines without drawing all lines in between first. */
	const total = lines.length;
	const drawNewest = useCallback(
		() => setWaiting(newestOnly(total, linesThatFit(window.innerHeight))),
		[total]
	);

	const drawn = useMemo(
		() => drawnLines(lines, { above, below }),
		[lines, above, below]
	);
	return { above, below, drawn, drawNewest, filling };
}
