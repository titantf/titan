"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const PAUSE_MS = 300;

/**
 * Text of a search box whose committed value lives in the address bar: the
 * box follows every keystroke, `commit` runs 300 ms after the last one with
 * the trimmed text, and only when it differs from what the address has. Text
 * shorter than `min` counts as no search. When the address changes from
 * outside (Back, a menu link, Reset), the box follows it, and what was typed
 * but not sent yet is dropped.
 */
export function useSearchText(
	committed: string,
	commit: (value: string) => void,
	min = 1
): [string, (value: string) => void] {
	const [text, setText] = useState(committed);
	const latest = useRef(commit);
	useEffect(() => {
		latest.current = commit;
	});
	// The search the address has, or gets with the change just sent.
	const sent = useRef(committed);
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	useEffect(() => {
		if (committed !== sent.current) {
			clearTimeout(timer.current);
			sent.current = committed;
			setText(committed);
		}
	}, [committed]);
	useEffect(() => () => clearTimeout(timer.current), []);
	const type = useCallback(
		(value: string) => {
			setText(value);
			clearTimeout(timer.current);
			timer.current = setTimeout(() => {
				const typed = value.trim();
				const next = typed.length < min ? "" : typed;
				if (next !== sent.current) {
					sent.current = next;
					latest.current(next);
				}
			}, PAUSE_MS);
		},
		[min]
	);
	return [text, type];
}
