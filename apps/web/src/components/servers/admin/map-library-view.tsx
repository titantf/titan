"use client";

import { Button } from "@hype/ui/components/button";
import {
	type UseQueryResult,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { MapIcon, PlusIcon, SearchXIcon } from "lucide-react";
import { useMemo } from "react";
import {
	FilterBar,
	FilterChips,
	SearchField,
	SortSelect,
} from "@/components/admin/kit/controls";
import { EmptyState } from "@/components/admin/kit/surface";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { RevealEnd, useReveal } from "@/components/site/reveal-end";
import { api, errorMessage } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import type { MapsResponse, NewMapItem } from "../types";
import { EditMapDialog, refreshMaps } from "./map-dialogs";
import { MapLibraryCard } from "./map-library-card";
import { type MapFacts, mapFacts } from "./map-library-facts";
import {
	LIBRARY_SORT_OPTIONS,
	librarySortOf,
	sortMaps,
} from "./map-library-sort";
import { poolCatalogQuery, poolUsageQuery } from "./map-pools/pool-queries";
import { MapsWithoutPicture } from "./maps-without-picture";
import {
	LoadError,
	SkeletonRows,
	useDialogTarget,
	useUrlSearch,
} from "./staff-list-parts";

/** Cards revealed at a time: 12 rows of 4 on a desktop. */
const CHUNK = 48;

/** No thumbnail; or an MvM map without a mission or a nav file. */
type ShowFilter = "all" | "lacks" | "none";

const EMPTY_HINTS: Record<ShowFilter, string> = {
	all: "Clear the filter to see every map.",
	lacks: "Every MvM map has a mission, and none is known to lack a nav file.",
	none: "Every map of the library has a thumbnail.",
};

const showFilterOf = (value: string): ShowFilter =>
	value === "none" || value === "lacks" ? value : "all";

interface LibraryFilters {
	q: string;
	sort: string;
	thumb: string;
}

/**
 * The grid of this page, or why there is none: loading, an empty library, no
 * match for the search or filter, or a load error.
 */
function LibraryBody({
	all,
	visible,
	query,
	filter,
	factsOf,
	canEdit,
	maps,
	onAdd,
	onEdit,
	onDelete,
}: {
	all: NewMapItem[] | undefined;
	visible: NewMapItem[];
	/** The trimmed search text, as typed. */
	query: string;
	filter: ShowFilter;
	/** Null until the pools and missions are loaded. */
	factsOf: ((map: string) => MapFacts) | null;
	canEdit: boolean;
	maps: UseQueryResult<MapsResponse>;
	onAdd: () => void;
	onEdit: (item: NewMapItem) => void;
	onDelete: (item: NewMapItem) => void;
}) {
	if (all && visible.length > 0) {
		return (
			<ul
				aria-label="Maps in the library"
				className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4"
			>
				{visible.map((item) => (
					<MapLibraryCard
						canEdit={canEdit}
						facts={factsOf?.(item.map) ?? null}
						item={item}
						key={item.id}
						onDelete={() => onDelete(item)}
						onEdit={() => onEdit(item)}
					/>
				))}
			</ul>
		);
	}
	if (all && all.length === 0) {
		return (
			<EmptyState
				action={
					canEdit ? (
						<Button onClick={onAdd}>
							<PlusIcon data-icon="inline-start" />
							Add maps
						</Button>
					) : null
				}
				hint={
					canEdit
						? "Add the maps that run on the servers. They show on the Maps page."
						: "An admin adds the maps that run on the servers."
				}
				icon={MapIcon}
				title="The library is empty"
			/>
		);
	}
	if (all) {
		const needle = query.toLowerCase();
		return (
			<EmptyState
				hint={
					needle
						? "Check the spelling or clear the search."
						: EMPTY_HINTS[filter]
				}
				icon={SearchXIcon}
				title={needle ? `No maps match "${query}"` : "Nothing to fix"}
			/>
		);
	}
	if (maps.error) {
		return (
			<LoadError
				error={maps.error}
				onRetry={() => maps.refetch()}
				title="Could not load the map library"
			/>
		);
	}
	return (
		<SkeletonRows
			className="aspect-[4/3] rounded-xl"
			count={8}
			layout="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4"
		/>
	);
}

/**
 * The map library as a grid: search, the filters for what is missing, three
 * orders, edit and delete. The library is loaded whole, so all of it happens
 * here. Pools, servers and missions come after it and are not waited for.
 */
export function MapLibraryView({
	maps,
	canEdit,
	filters,
	setFilters,
	onAdd,
}: {
	maps: UseQueryResult<MapsResponse>;
	canEdit: boolean;
	filters: LibraryFilters;
	setFilters: (patch: Partial<LibraryFilters>) => void;
	onAdd: () => void;
}) {
	const queryClient = useQueryClient();
	const thumb = showFilterOf(filters.thumb);
	const catalogRead = useQuery(poolCatalogQuery);
	const usageRead = useQuery(poolUsageQuery);
	const catalog = catalogRead.data;
	const usage = usageRead.data;
	const factsOf = useMemo(
		() => (catalog && usage ? mapFacts(catalog, usage.items) : null),
		[catalog, usage]
	);
	const sort = librarySortOf(filters.sort);
	const [search, setSearch] = useUrlSearch(filters.q, (q) => setFilters({ q }));
	const editing = useDialogTarget<NewMapItem>();
	const deleting = useDialogTarget<NewMapItem>();

	const remove = useMutation({
		mutationFn: (map: NewMapItem) =>
			api.delete<{ ok: true }>(`/api/servers/admin/maps/${map.id}`),
		onError: (error, map) =>
			toast.error(errorMessage(error, "Could not delete the map"), {
				id: `delete-map-${map.id}`,
			}),
		// The dialog is gone by now: say that it runs (#1533).
		onMutate: (map) => {
			toast.loading(`Deleting ${map.map}`, {
				id: `delete-map-${map.id}`,
			});
		},
		onSuccess: (_data, map) => {
			toast.success(`Deleted ${map.map}`, {
				id: `delete-map-${map.id}`,
			});
			refreshMaps(queryClient);
		},
	});

	const all = maps.data?.items;
	const needle = search.trim().toLowerCase();
	const named = useMemo(
		() =>
			sortMaps(
				(all ?? []).filter(
					(m) => !needle || m.map.toLowerCase().includes(needle)
				),
				sort
			),
		[all, needle, sort]
	);
	const withoutThumb = useMemo(
		() => named.filter((m) => !m.thumbnailUrl),
		[named]
	);
	const lacking = useMemo(
		() => (factsOf ? named.filter((m) => factsOf(m.map).flags.length > 0) : []),
		[factsOf, named]
	);
	/** This filter alone cannot work without the pools and missions. */
	const waiting = thumb === "lacks" && !factsOf;
	const factsFailed = [catalogRead, usageRead].find((q) => q.error && !q.data);
	const shown = { all: named, lacks: lacking, none: withoutThumb }[thumb];
	// The whole library is here already: reveal it chunk by chunk, starting
	// over when the search, filter or order changes.
	const reveal = useReveal(shown.length, CHUNK, `${needle}|${thumb}|${sort}`);
	const visible = shown.slice(0, reveal.shown);

	return (
		<div className="space-y-4">
			<MapsWithoutPicture maps={catalog?.noPicture ?? []} />
			<FilterBar>
				<SearchField
					className="md:max-w-xs"
					label="Search the library by map name"
					onChange={setSearch}
					placeholder="Search by map name"
					value={search}
				/>
				<FilterChips<ShowFilter>
					label="Show"
					onChange={(next) => setFilters({ thumb: next })}
					options={[
						{
							count: all ? named.length : undefined,
							label: "All",
							value: "all",
						},
						{
							count: all ? withoutThumb.length : undefined,
							label: "No thumbnail",
							value: "none",
						},
						{
							count: all && factsOf ? lacking.length : undefined,
							label: "No mission or nav file",
							value: "lacks",
						},
					]}
					value={thumb}
				/>
				<SortSelect
					onChange={(next) => setFilters({ sort: next })}
					options={LIBRARY_SORT_OPTIONS}
					value={sort}
				/>
			</FilterBar>
			{waiting && factsFailed ? (
				<LoadError
					error={factsFailed.error}
					onRetry={() => factsFailed.refetch()}
					title="Could not load what the maps lack"
				/>
			) : (
				<LibraryBody
					all={waiting ? undefined : all}
					canEdit={canEdit}
					factsOf={factsOf}
					filter={thumb}
					maps={maps}
					onAdd={onAdd}
					onDelete={deleting.show}
					onEdit={editing.show}
					query={search.trim()}
					visible={visible}
				/>
			)}
			{all && !waiting ? <RevealEnd noun="maps" reveal={reveal} /> : null}
			{editing.target ? (
				<EditMapDialog
					facts={factsOf?.(editing.target.map) ?? null}
					key={editing.id}
					map={editing.target}
					onOpenChange={editing.setOpen}
					open={editing.open}
				/>
			) : null}
			{deleting.target ? (
				<ConfirmDialog
					confirmLabel="Delete map"
					description="Removes it from the Maps page for everyone. You can add it again later; it will then be dated the day you add it."
					destructive
					onConfirm={() => deleting.target && remove.mutate(deleting.target)}
					onOpenChange={deleting.setOpen}
					open={deleting.open}
					title={`Delete ${deleting.target.map} from the library?`}
				/>
			) : null}
		</div>
	);
}
