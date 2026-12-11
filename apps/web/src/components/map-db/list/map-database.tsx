"use client";

import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useCallback, useTransition } from "react";

import { resultsLabel } from "./filters";
import type { MapDatabaseData } from "./load-maps";
import { EmptyDatabase, MapListError, NoResults } from "./map-list-states";
import type { ListNavigate } from "./map-toolbar";
import { MapToolbar } from "./map-toolbar";
import { MapWall } from "./map-wall";
import { NewMapsShelf } from "./new-maps-shelf";
import type { MapListState } from "./url-state";
import { isFiltered, listHref, listQuery } from "./url-state";

/**
 * /maps: search, sort and mode chips, the "New maps" shelf, then the wall.
 * Draws only what the server sent for the URL state; every change is a
 * navigation (kept in the URL), during which the old wall stays, dimmed.
 */
export function MapDatabase({
	data,
	state,
}: {
	data: MapDatabaseData;
	state: MapListState;
}) {
	const router = useRouter();
	const [pending, startTransition] = useTransition();

	const navigate = useCallback<ListNavigate>(
		(patch, { replace = false } = {}) => {
			const href = listHref(state, patch) as Route;
			startTransition(() => {
				if (replace) {
					router.replace(href, { scroll: false });
				} else {
					router.push(href, { scroll: false });
				}
			});
		},
		[router, state]
	);

	if (!data.ok) {
		return (
			<MapListError
				message={data.message}
				onRetry={() => startTransition(() => router.refresh())}
				retrying={pending}
			/>
		);
	}

	const { list, newest } = data;
	const filtered = isFiltered(state);
	if (list.total === 0 && list.modes.length === 0 && !filtered) {
		return <EmptyDatabase />;
	}

	return (
		<div className="space-y-8">
			<MapToolbar modes={list.modes} navigate={navigate} state={state} />
			<div
				aria-busy={pending}
				className={cn(
					"space-y-8 transition-opacity motion-reduce:transition-none",
					pending && "opacity-60"
				)}
			>
				{newest.length > 0 ? (
					<NewMapsShelf
						allHref={listHref(state, { sort: "newest" })}
						maps={newest}
					/>
				) : null}
				<section aria-labelledby="all-maps-title" className="space-y-3">
					<div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
						<h2
							className="font-display text-lg leading-none font-extrabold uppercase sm:text-xl"
							id="all-maps-title"
						>
							{filtered ? "Results" : "All maps"}
						</h2>
						<p
							aria-live="polite"
							className="text-muted-foreground text-sm"
							role="status"
						>
							{resultsLabel(list.total, state)}
						</p>
					</div>
					{list.items.length === 0 ? (
						<NoResults
							onClear={() => navigate({ mode: null, q: "" })}
							state={state}
						/>
					) : (
						<MapWall key={listQuery(state)} list={list} state={state} />
					)}
				</section>
			</div>
		</div>
	);
}
