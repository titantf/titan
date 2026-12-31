"use client";

import type { DropRow, DropsPage } from "@hype/contracts/item-history";
import { DROPS_POLL_MS } from "@hype/contracts/item-history-limits";
import {
	type InfiniteData,
	type QueryClient,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";

import { useCursorList } from "@/components/market/use-cursor-list";
import { api } from "@/lib/api-client";
import { livePoll } from "@/lib/query-policy";

import { ITEMS_KEY } from "../query-keys";
import {
	type ArrivedDrops,
	addArrived,
	DROPS_PATH,
	type DropFilters,
	dropsApiQuery,
	mergeById,
	NONE_ARRIVED,
} from "./drop-text";

/** New rows slide in by themselves while the reader is this close to the top. */
const NEAR_TOP_PX = 240;

const feedKey = ({ how, quality }: DropFilters) =>
	[...ITEMS_KEY, "drops", how, quality] as const;
const arrivedKeyOf = (filters: DropFilters) =>
	[...feedKey(filters), "arrived"] as const;

/** The list is `page` alone again, with the older pages still to come. */
async function startOver(
	queryClient: QueryClient,
	filters: DropFilters,
	page: DropsPage
): Promise<void> {
	// Both reads: an answer on its way belongs to the old list.
	await queryClient.cancelQueries({ queryKey: feedKey(filters) });
	queryClient.setQueryData<InfiniteData<DropsPage, string | null>>(
		feedKey(filters),
		{ pageParams: [null], pages: [page] }
	);
	queryClient.setQueryData<ArrivedDrops>(arrivedKeyOf(filters), NONE_ARRIVED);
}

/**
 * The rows of one filter: the first page (`initial` when the server
 * rendered this filter, otherwise read here), the older pages the reader
 * asked for, and the rows that arrived since. The poll runs every
 * DROPS_POLL_MS while the tab is visible and adds rows on top: loaded pages and
 * the scroll position stay as they are. Away from the top, new rows wait behind
 * `waiting` until the reader shows them. The server has no "since" parameter, so
 * the poll reads the first page again (a shared, 5 second cached read). Now and
 * then the list starts over with that page (`addArrived` says when).
 */
export function useDropsFeed(
	filters: DropFilters,
	initial: DropsPage | undefined
) {
	const queryClient = useQueryClient();
	const { items: loaded, query } = useCursorList<DropRow>({
		initial,
		params: dropsApiQuery(filters),
		path: DROPS_PATH,
		queryKey: feedKey(filters),
	});
	const newestLoaded = loaded[0]?.id ?? null;
	const arrivedKey = arrivedKeyOf(filters);
	const { data: arrived, error: pollError } = useQuery({
		// Nothing to be newer than until the first page is there.
		enabled: !query.isPending,
		initialData: NONE_ARRIVED,
		queryFn: async () => {
			const seen =
				queryClient.getQueryData<ArrivedDrops>(arrivedKey) ?? NONE_ARRIVED;
			const page = await api.get<DropsPage>(DROPS_PATH, dropsApiQuery(filters));
			return addArrived(seen, page, newestLoaded);
		},
		queryKey: arrivedKey,
		// Paused by TanStack Query while the tab is hidden.
		refetchInterval: livePoll(DROPS_POLL_MS),
		retry: false,
		staleTime: DROPS_POLL_MS,
	});

	// The newest arrived row the reader has been shown.
	const [shownUpTo, setShownUpTo] = useState<string | null>(null);
	const { restart, rows: news } = arrived;
	const newestArrived = news[0]?.id ?? null;
	const { how, quality } = filters;
	const showArrived = useCallback(() => {
		setShownUpTo(newestArrived);
		if (restart) {
			startOver(queryClient, { how, quality }, restart);
		}
	}, [how, newestArrived, quality, queryClient, restart]);
	useEffect(() => {
		if (newestArrived && window.scrollY < NEAR_TOP_PX) {
			showArrived();
		}
	}, [newestArrived, showArrived]);

	const shown = shownUpTo ? news.filter((row) => row.id <= shownUpTo) : [];
	return {
		/** Ids of the rows that arrived while the page was open (they animate in). */
		arrivedIds: new Set(shown.map((row) => row.id)),
		pollError,
		query,
		rows: mergeById(shown, loaded),
		showArrived,
		/** New rows held back because the reader is further down the page. */
		waiting: news.length - shown.length,
	};
}
