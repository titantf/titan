"use client";

// The site search (#819): the pages, settings and achievements this browser
// knows, what `GET /api/core/search` found and what the docs search found.
// One hook for the /search page and the search menu, so both show the same
// results for the same words.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
	missedSections,
	searchReady,
	searchResults,
} from "@/components/core/site-search";
import type { SearchSection } from "@/components/core/types";
import { useFlags } from "@/hooks/use-flags";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { docsResults } from "@/lib/docs/found";
import { docsSearchKey, searchDocs } from "@/lib/docs/search-client";
import { normalizeSearchQuery } from "@/lib/docs/shared";
import {
	DOCS_TITLE,
	type FoundGroup,
	foundGroups,
	localGroups,
} from "@/lib/site-results";
import { viewerOf } from "@/lib/staff-role";

/** How long typing must pause before the server is asked (ms). */
const SEARCH_DEBOUNCE_MS = 200;

/** `value` trimmed, once it has stood still for SEARCH_DEBOUNCE_MS. */
function useDebouncedQuery(value: string): string {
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

export interface SiteSearch {
	/** The server did not answer: what is listed is only what this browser knows. */
	failed: boolean;
	/** Every group with a result, the best match first. */
	groups: FoundGroup[];
	/** The parts that could not be searched, by the title of their group. */
	missed: string[];
	/** Everything has answered and there is nothing. */
	nothing: boolean;
	/** Asks again what did not answer. */
	retry: () => void;
	/** It is being asked again. */
	retrying: boolean;
	/** More may still come. */
	searching: boolean;
	/** The words once typing paused: what the address keeps. */
	words: string;
}

/** What the site has for the words typed so far. */
export function useSiteSearch(typed: string): SiteSearch {
	const { data: me } = useMe();
	const flags = useFlags();
	const trimmed = typed.trim();
	const words = useDebouncedQuery(typed);
	const ready = searchReady(words);
	const term = normalizeSearchQuery(words);
	const site = useQuery({
		enabled: ready,
		queryFn: () =>
			api.get<{ sections: SearchSection[] }>("/api/core/search", { q: words }),
		queryKey: ["core", "search", words],
		staleTime: 30_000,
	});
	const docs = useQuery({
		enabled: ready,
		queryFn: ({ signal }) => searchDocs(term, signal),
		queryKey: docsSearchKey(term),
		staleTime: 5 * 60_000,
	});

	// The answers to the last words never stand under new ones.
	const current = ready && words === trimmed;
	const searching =
		searchReady(trimmed) && !(current && !site.isPending && !docs.isPending);
	const failed = current && site.isError;
	const missed = current
		? [
				...missedSections(words, site.data?.sections),
				...(docs.isError ? [DOCS_TITLE] : []),
			]
		: [];
	const retry = () => {
		if (site.isError || missedSections(words, site.data?.sections).length > 0) {
			site.refetch();
		}
		if (docs.isError) {
			docs.refetch();
		}
	};
	const groups = foundGroups(
		localGroups(
			trimmed,
			me
				? {
						role: viewerOf(me)?.role,
						staff: Boolean(me.twoStep),
						steamId: me.user.steamId,
					}
				: null,
			flags
		),
		current ? searchResults(words, site.data?.sections).sections : [],
		current && docs.data ? docsResults(term, docs.data) : []
	);
	return {
		failed,
		groups,
		missed,
		nothing:
			trimmed.length > 0 &&
			!(searching || failed) &&
			missed.length === 0 &&
			groups.length === 0,
		retry,
		retrying: current && (site.isFetching || docs.isFetching),
		searching,
		words,
	};
}
