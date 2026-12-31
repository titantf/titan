"use client";

import type { MapList } from "@hype/contracts/maps";
import { useInfiniteQuery } from "@tanstack/react-query";
import {
	InfiniteEnd,
	nextPageParam,
	uniqueItems,
} from "@/components/site/infinite-list";
import { api } from "@/lib/api-client";
import { longList } from "@/lib/long-list";

import { MapCard } from "./map-card";
import { apiQuery, type MapListState } from "./url-state";

/**
 * The wall of map cards. It keeps loading the page after the last cursor
 * (GET /api/maps) as the end nears the screen. Remount it (key) when the
 * state changes.
 */
export function MapWall({
	eagerCards,
	list,
	state,
}: {
	/** The first cards load their pictures at once; the rest when scrolled near. */
	eagerCards: number;
	list: MapList;
	state: MapListState;
}) {
	const query = apiQuery(state);
	const wall = useInfiniteQuery({
		getNextPageParam: nextPageParam,
		initialData: { pageParams: [undefined], pages: [list] },
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) =>
			api.get<MapList>("/api/maps", apiQuery(state, pageParam as string)),
		queryKey: ["maps", "wall", query],
	});
	const items = uniqueItems(wall.data.pages, (m) => m.name);

	return (
		<div className="space-y-6">
			<ul
				className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4"
				data-long-list="cards"
				ref={longList}
			>
				{items.map((map, index) => (
					<li className="grid" key={map.name}>
						<MapCard eager={index < eagerCards} map={map} sort={state.sort} />
					</li>
				))}
			</ul>
			<InfiniteEnd
				count={items.length}
				noun="maps"
				query={wall}
				skeletonClassName="h-40 rounded-xl"
			/>
		</div>
	);
}
