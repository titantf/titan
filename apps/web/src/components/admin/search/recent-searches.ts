"use client";

// The console search's recent searches, kept in this browser only, for each
// staff member apart.
import { useCallback, useEffect, useMemo } from "react";

import { useAccountValue } from "@/hooks/use-account-value";

import { pushRecent } from "./admin-search-match";

const KEY = "titan.admin-search.recent";
const MAX = 6;

/** What the browser kept; anything it cannot read is no searches. */
export function readRecent(text: string | null): string[] {
	try {
		const kept: unknown = JSON.parse(text ?? "[]");
		return Array.isArray(kept)
			? kept.filter((q): q is string => typeof q === "string").slice(0, MAX)
			: [];
	} catch {
		return [];
	}
}

/** Recent searches, newest first, with `remember` and `clear`. */
export function useRecentSearches() {
	const [stored, setStored] = useAccountValue(KEY);
	const recent = useMemo(() => readRecent(stored), [stored]);
	// The list from before it had an owner: nobody knows whose words it holds.
	useEffect(() => {
		try {
			window.localStorage.removeItem(KEY);
		} catch {
			// Storage is blocked: there is no list.
		}
	}, []);
	const remember = useCallback(
		(query: string) =>
			setStored(JSON.stringify(pushRecent(recent, query, MAX))),
		[recent, setStored]
	);
	const clear = useCallback(() => setStored(null), [setStored]);
	return { clear, recent, remember };
}
