"use client";

// The site search (`GET /api/core/search`): players, servers, items, posts and
// forum threads. One query for the /search page and the search palette, so
// both show the same results for the same words.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { api } from "@/lib/api-client";
import { searchReady, searchResults } from "./site-search";
import type { SearchSection } from "./types";

/** Legacy navbar search: 400 ms debounce. */
export const SEARCH_DEBOUNCE_MS = 400;

/** `value` trimmed, once it has stood still for SEARCH_DEBOUNCE_MS. */
export function useDebouncedQuery(value: string): string {
	const [query, setQuery] = useState(value.trim());
	useEffect(() => {
		const timer = window.setTimeout(
			() => setQuery(value.trim()),
			SEARCH_DEBOUNCE_MS
		);
		return () => window.clearTimeout(timer);
	}, [value]);
	return query;
}

/** The sections that have results, and how many results there are in all. */
export function useSiteSearch(query: string) {
	const ready = searchReady(query);
	const search = useQuery({
		enabled: ready,
		placeholderData: keepPreviousData,
		queryFn: () =>
			api.get<{ sections: SearchSection[] }>("/api/core/search", { q: query }),
		queryKey: ["core", "search", query],
	});
	return {
		error: ready ? search.error : null,
		isPending: ready && search.isPending,
		isSuccess: ready && search.isSuccess,
		ready,
		refetch: search.refetch,
		...searchResults(query, search.data?.sections),
	};
}
