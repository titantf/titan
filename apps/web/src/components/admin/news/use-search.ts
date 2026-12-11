"use client";

import { useEffect, useRef, useState } from "react";

import { useDebouncedValue } from "@/hooks/use-debounced-value";

/**
 * Text of a search box whose committed value lives in the address bar: the
 * box updates at once, `commit` runs 300 ms after the last keystroke with the
 * trimmed text (only when it differs from what the address already has).
 */
export function useSearchText(
	committed: string,
	commit: (value: string) => void,
	ms = 300
): [string, (value: string) => void] {
	const [text, setText] = useState(committed);
	const debounced = useDebouncedValue(text, ms);
	const latest = useRef({ commit, committed });
	useEffect(() => {
		latest.current = { commit, committed };
	});
	useEffect(() => {
		const next = debounced.trim();
		if (next !== latest.current.committed) {
			latest.current.commit(next);
		}
	}, [debounced]);
	return [text, setText];
}
