"use client";

import { Button } from "@hype/ui/components/button";
import type { UseQueryResult } from "@tanstack/react-query";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { MapIcon, PlusIcon, SearchXIcon } from "lucide-react";
import { useEffect, useMemo } from "react";
import {
	FilterBar,
	FilterChips,
	Pager,
	SearchField,
	SortSelect,
} from "@/components/admin/kit/controls";
import { EmptyState } from "@/components/admin/kit/surface";
import { pageOf } from "@/components/admin/kit/use-url-filters";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { api, errorMessage } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import type { MapsResponse, NewMapItem } from "../types";
import { EditMapDialog, MAPS_KEY } from "./map-dialogs";
import { MapLibraryCard } from "./map-library-card";
import {
	LIBRARY_SORT_OPTIONS,
	librarySortOf,
	sortMaps,
} from "./map-library-sort";
import {
	LoadError,
	SkeletonRows,
	useDialogTarget,
	useUrlSearch,
} from "./staff-list-parts";

/** Cards per page: 12 rows of 4 on a desktop, a long but finite scroll on a phone. */
const PER_PAGE = 48;

type ThumbFilter = "all" | "none";

interface LibraryFilters {
	page: string;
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
						: "Every map of the library has a thumbnail."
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
 * The map library as a grid: search, the "no thumbnail" filter, three orders,
 * edit and delete. The library is loaded whole, so all of it happens here.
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
	const thumb: ThumbFilter = filters.thumb === "none" ? "none" : "all";
	const sort = librarySortOf(filters.sort);
	const [search, setSearch] = useUrlSearch(filters.q, (q) => setFilters({ q }));
	const editing = useDialogTarget<NewMapItem>();
	const deleting = useDialogTarget<NewMapItem>();

	const remove = useMutation({
		mutationFn: (map: NewMapItem) =>
			api.delete<{ ok: true }>(`/api/servers/admin/maps/${map.id}`),
		onError: (error) =>
			toast.error(errorMessage(error, "Could not delete the map")),
		onSuccess: (_data, map) => {
			toast.success(`Deleted ${map.map}`);
			queryClient.invalidateQueries({ queryKey: MAPS_KEY });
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
	const shown = thumb === "none" ? withoutThumb : named;
	const pages = Math.max(1, Math.ceil(shown.length / PER_PAGE));
	const page = Math.min(pageOf(filters.page), pages);
	const visible = shown.slice((page - 1) * PER_PAGE, page * PER_PAGE);

	// A filter that shortens the list must not leave the address on a page past the end.
	const pastEnd = all && pageOf(filters.page) > pages ? pages : null;
	useEffect(() => {
		if (pastEnd !== null) {
			setFilters({ page: String(pastEnd) });
		}
	}, [pastEnd, setFilters]);

	return (
		<div className="space-y-4">
			<FilterBar>
				<SearchField
					className="md:max-w-xs"
					label="Search the library by map name"
					onChange={setSearch}
					placeholder="Search by map name"
					value={search}
				/>
				<FilterChips<ThumbFilter>
					label="Thumbnail"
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
					]}
					value={thumb}
				/>
				<SortSelect
					onChange={(next) => setFilters({ sort: next })}
					options={LIBRARY_SORT_OPTIONS}
					value={sort}
				/>
			</FilterBar>
			<LibraryBody
				all={all}
				canEdit={canEdit}
				maps={maps}
				onAdd={onAdd}
				onDelete={deleting.show}
				onEdit={editing.show}
				query={search.trim()}
				visible={visible}
			/>
			{all ? (
				<Pager
					limit={PER_PAGE}
					noun="map"
					onPage={(next) => setFilters({ page: String(next) })}
					page={page}
					pages={pages}
					total={shown.length}
				/>
			) : null}
			{editing.target ? (
				<EditMapDialog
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
