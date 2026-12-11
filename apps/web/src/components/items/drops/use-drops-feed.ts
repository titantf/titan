"use client";

import type { DropRow, DropsPage } from "@hype/contracts/item-history";
import { DROPS_POLL_MS } from "@hype/contracts/item-history-limits";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";

import { useCursorList } from "@/components/market/use-cursor-list";
import { api } from "@/lib/api-client";
import { livePoll } from "@/lib/query-policy";

import { ITEMS_KEY } from "../query-keys";
import type { DropFilters } from "./drop-text";
import { DROPS_PATH, dropsApiQuery, mergeById, newerThan } from "./drop-text";

/** New rows slide in by themselves while the reader is this close to the top. */
const NEAR_TOP_PX = 240;

/**
 * The rows of this filter that are newer than `newestId`, newest first.
 * The server has no "since" parameter yet, so this reads the first page
 * again (a shared, 5 second cached read) and keeps what is newer. When the
 * API learns `since`, or the feed moves to push, only this function changes.
 */
export async function fetchNewerDrops(
	filters: DropFilters,
	newestId: string | null
): Promise<DropRow[]> {
	const page = await api.get<DropsPage>(DROPS_PATH, dropsApiQuery(filters));
	return newerThan(page.items, newestId);
}

/**
 * The rows of one filter: the first page (`initial` when the server
 * rendered this filter, otherwise read here), the older pages the reader
 * asked for, and the rows that arrived since. The
 * poll runs every DROPS_POLL_MS while the tab is visible and only ever adds
 * rows on top: loaded pages and the scroll position stay as they are. Away
 * from the top, new rows wait behind `waiting` until the reader shows them.
 */
export function useDropsFeed(
	filters: DropFilters,
	initial: DropsPage | undefined
) {
	const queryClient = useQueryClient();
	const key = [...ITEMS_KEY, "drops", filters.how, filters.quality];
	const { items: loaded, query } = useCursorList<DropRow>({
		initial,
		params: dropsApiQuery(filters),
		path: DROPS_PATH,
		queryKey: key,
	});
	const newestLoaded = loaded[0]?.id ?? null;
	const arrivedKey = [...key, "arrived"];
	const { data: arrived, error: pollError } = useQuery({
		// Nothing to be newer than until the first page is there.
		enabled: !query.isPending,
		initialData: [] as DropRow[],
		queryFn: async () => {
			const seen = queryClient.getQueryData<DropRow[]>(arrivedKey) ?? [];
			const newest = seen[0]?.id ?? newestLoaded;
			return mergeById(await fetchNewerDrops(filters, newest), seen);
		},
		queryKey: arrivedKey,
		// Paused by TanStack Query while the tab is hidden.
		refetchInterval: livePoll(DROPS_POLL_MS),
		retry: false,
		staleTime: DROPS_POLL_MS,
	});

	// The newest arrived row the reader has been shown.
	const [shownUpTo, setShownUpTo] = useState<string | null>(null);
	const newestArrived = arrived[0]?.id ?? null;
	const showArrived = useCallback(
		() => setShownUpTo(newestArrived),
		[newestArrived]
	);
	useEffect(() => {
		if (newestArrived && window.scrollY < NEAR_TOP_PX) {
			setShownUpTo(newestArrived);
		}
	}, [newestArrived]);

	const shown = shownUpTo ? arrived.filter((row) => row.id <= shownUpTo) : [];
	return {
		/** Ids of the rows that arrived while the page was open (they animate in). */
		arrivedIds: new Set(shown.map((row) => row.id)),
		pollError,
		query,
		rows: mergeById(shown, loaded),
		showArrived,
		/** New rows held back because the reader is further down the page. */
		waiting: arrived.length - shown.length,
	};
}
