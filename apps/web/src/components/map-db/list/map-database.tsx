"use client";

import { cn } from "@hype/ui/lib/utils";
import { useRouter } from "next/navigation";
import { useCallback, useTransition } from "react";

import { useWantedUrl } from "@/components/site/wanted-url";
import { SectionTitle } from "@/components/supply/section-title";

import { resultsLabel } from "./filters";
import type { MapDatabaseData } from "./load-maps";
import { EmptyDatabase, MapListError, NoResults } from "./map-list-states";
import { MapRows } from "./map-rows";
import { type ListNavigate, MapSortSelect, MapToolbar } from "./map-toolbar";
import { MapWall } from "./map-wall";
import {
	ALL_MAPS_ID,
	isFiltered,
	listHref,
	listQuery,
	type MapListState,
	parseListState,
} from "./url-state";

/** Pictures in the first row of cards, which load at once. */
const EAGER_CARDS = 4;

/**
 * /maps: search and mode chips, the rows, then every map with its sort.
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
	const [retrying, startTransition] = useTransition();
	const { go, pending } = useWantedUrl();

	const navigate = useCallback<ListNavigate>(
		(patch, { replace = false } = {}) =>
			go(
				({ searchParams }) =>
					listHref(parseListState(Object.fromEntries(searchParams)), patch),
				{ push: !replace }
			),
		[go]
	);

	if (!data.ok) {
		return (
			<MapListError
				message={data.message}
				onRetry={() => startTransition(() => router.refresh())}
				retrying={retrying}
			/>
		);
	}

	const { list, rows } = data;
	const hasRows = rows !== null && rows.rows.length > 0;
	if (list.total === 0 && list.modes.length === 0 && !isFiltered(state)) {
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
				{hasRows ? (
					<MapRows data={rows} eagerCards={EAGER_CARDS} state={state} />
				) : null}
				<section
					aria-labelledby="all-maps-title"
					className="scroll-mt-20 space-y-3"
					id={ALL_MAPS_ID}
				>
					<div className="flex flex-wrap items-end justify-between gap-3">
						<SectionTitle
							id="all-maps-title"
							meta={
								<p
									aria-live="polite"
									className="text-muted-foreground text-sm"
									role="status"
								>
									{resultsLabel(list.total, state)}
								</p>
							}
							title={state.q ? "Results" : "All maps"}
						/>
						<MapSortSelect navigate={navigate} sort={state.sort} />
					</div>
					{list.items.length === 0 ? (
						<NoResults
							onClear={() => navigate({ mode: null, q: "" })}
							state={state}
						/>
					) : (
						<MapWall
							eagerCards={hasRows ? 0 : EAGER_CARDS}
							key={listQuery(state)}
							list={list}
							state={state}
						/>
					)}
				</section>
			</div>
		</div>
	);
}
