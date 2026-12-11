"use client";

// The account's loadouts as queries: the public Browse list, the ones the
// viewer made, the ones they saved from others, and the changes to them.
// Every call goes through lib/tf2/loadouts; this file only names the caches
// and says which ones a change makes stale.

import type {
	BrowseSort,
	Loadout,
	Visibility,
} from "@hype/contracts/tf2-creations/index";
import type { TfClass } from "@hype/tf-stage";
import type { InfiniteData } from "@tanstack/react-query";
import {
	useInfiniteQuery,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import { useEffect } from "react";

import {
	browseLoadouts,
	deleteLoadout,
	myLoadouts,
	savedLoadouts,
	setLoadoutSaved,
	updateLoadout,
} from "@/lib/tf2/loadouts";
import { toast } from "@/lib/toast";

import { loadoutErrorText } from "./loadout-errors";

export type LoadoutSummary = Loadout["Summary"];
export type LoadoutDetail = Loadout["Detail"];
type LoadoutPage = Loadout["Page"];

export const LOADOUTS_KEY = ["tf2", "loadouts"] as const;
const BROWSE_KEY = [...LOADOUTS_KEY, "browse"] as const;
const MINE_KEY = [...LOADOUTS_KEY, "mine"] as const;
const SAVED_KEY = [...LOADOUTS_KEY, "saved"] as const;

export const loadoutDetailKey = (slug: string) =>
	[...LOADOUTS_KEY, "detail", slug] as const;

const FIRST_PAGE = null as string | null;
const nextCursor = (page: LoadoutPage) => page.nextCursor;

/** Every row of the pages loaded so far. */
export function pageItems(
	data: InfiniteData<LoadoutPage> | undefined
): LoadoutSummary[] {
	return data?.pages.flatMap((page) => page.items) ?? [];
}

export interface BrowseFilters {
	/** Null shows every class. */
	cls: TfClass | null;
	sort: BrowseSort;
}

/** The public list, newest or most saved first. */
export function useBrowseLoadouts({ cls, sort }: BrowseFilters) {
	return useInfiniteQuery({
		getNextPageParam: nextCursor,
		initialPageParam: FIRST_PAGE,
		queryFn: ({ pageParam }) =>
			browseLoadouts({
				class: cls ?? undefined,
				cursor: pageParam ?? undefined,
				sort,
			}),
		queryKey: [...BROWSE_KEY, sort, cls],
	});
}

/** The loadouts the viewer made, private ones included. */
export function useMyLoadouts() {
	return useInfiniteQuery({
		getNextPageParam: nextCursor,
		initialPageParam: FIRST_PAGE,
		queryFn: ({ pageParam }) => myLoadouts(pageParam ?? undefined),
		queryKey: MINE_KEY,
	});
}

/** The loadouts of other players the viewer saved. */
export function useSavedLoadouts(enabled = true) {
	return useInfiniteQuery({
		enabled,
		getNextPageParam: nextCursor,
		initialPageParam: FIRST_PAGE,
		queryFn: ({ pageParam }) => savedLoadouts(pageParam ?? undefined),
		queryKey: SAVED_KEY,
	});
}

/** Pages of the saved list read to mark saved cards in Browse. */
const SAVED_PAGES_READ = 5;

/**
 * The slugs the viewer has saved, so Browse can show which cards are kept.
 * A list row does not say it itself, so this reads the newest pages of the
 * saved list; a loadout saved longer ago shows as saved once it is pressed.
 */
export function useSavedSlugs(signedIn: boolean): ReadonlySet<string> {
	const saved = useSavedLoadouts(signedIn);
	const pages = saved.data?.pages.length ?? 0;
	const { fetchNextPage, hasNextPage, isFetchingNextPage } = saved;
	useEffect(() => {
		if (hasNextPage && !isFetchingNextPage && pages < SAVED_PAGES_READ) {
			fetchNextPage();
		}
	}, [fetchNextPage, hasNextPage, isFetchingNextPage, pages]);
	return new Set(pageItems(saved.data).map((row) => row.slug));
}

/** Every list is stale after a loadout is made, changed or deleted. */
export function useRefreshLoadouts() {
	const queryClient = useQueryClient();
	return () => queryClient.invalidateQueries({ queryKey: LOADOUTS_KEY });
}

/** Keeps a loadout of another player, or lets it go. */
export function useSaveToggle() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: ({ saved, slug }: { saved: boolean; slug: string }) =>
			setLoadoutSaved(slug, saved),
		onError: (error) => toast.error(loadoutErrorText(error)),
		onSuccess: (_state, { slug }) => {
			// Browse keeps its order while the viewer is looking at it; the saved
			// list and the open loadout follow at once.
			queryClient.invalidateQueries({ queryKey: SAVED_KEY });
			queryClient.invalidateQueries({ queryKey: loadoutDetailKey(slug) });
		},
	});
}

/** Renames one of the viewer's loadouts, or changes who can see it. */
export function useChangeLoadout(slug: string) {
	const refresh = useRefreshLoadouts();
	return useMutation({
		mutationFn: (change: { name?: string; visibility?: Visibility }) =>
			updateLoadout(slug, change),
		onError: (error) => toast.error(loadoutErrorText(error)),
		onSuccess: refresh,
	});
}

export function useDeleteLoadout(slug: string) {
	const refresh = useRefreshLoadouts();
	return useMutation({
		mutationFn: () => deleteLoadout(slug),
		onError: (error) => toast.error(loadoutErrorText(error)),
		onSuccess: () => {
			toast.success("Loadout deleted.");
			return refresh();
		},
	});
}
