"use client";

import { useEffect, useRef, useState } from "react";

import { useDebouncedValue } from "@/hooks/use-debounced-value";

/**
 * Text of a search box whose committed value lives in the address bar: the
 * box follows every keystroke, `commit` runs 300 ms after the last one with
 * the trimmed text, and only when it differs from what the address has.
 */
export function useSearchText(
	committed: string,
	commit: (value: string) => void
): [string, (value: string) => void] {
	const [text, setText] = useState(committed);
	const settled = useDebouncedValue(text, 300);
	const latest = useRef({ commit, committed });
	useEffect(() => {
		latest.current = { commit, committed };
	});
	useEffect(() => {
		const next = settled.trim();
		if (next !== latest.current.committed) {
			latest.current.commit(next);
		}
	}, [settled]);
	return [text, setText];
}
