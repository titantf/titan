"use client";

import type { MapList, MapSummary } from "@hype/contracts/maps";
import { Button } from "@hype/ui/components/button";
import { useState } from "react";
import { Num } from "@/components/core/num";
import { MoreSkeleton } from "@/components/site/load-more";
import { api } from "@/lib/api-client";

import { MapCard } from "./map-card";
import { apiQuery, type MapListState } from "./url-state";

/** Cards on the first row load at once; the rest when scrolled near. */
const EAGER_CARDS = 4;

/**
 * The wall of map cards with "Load more", which asks GET /api/maps for the
 * page after the last cursor. Remount it (key) when the state changes.
 */
export function MapWall({
	list,
	state,
}: {
	list: MapList;
	state: MapListState;
}) {
	const [extra, setExtra] = useState<MapSummary[]>([]);
	const [cursor, setCursor] = useState(list.nextCursor);
	const [loading, setLoading] = useState(false);
	const [failed, setFailed] = useState(false);
	const items = extra.length > 0 ? [...list.items, ...extra] : list.items;

	const loadMore = async () => {
		setLoading(true);
		setFailed(false);
		try {
			const page = await api.get<MapList>("/api/maps", apiQuery(state, cursor));
			const seen = new Set(items.map((m) => m.name));
			const fresh = page.items.filter((m) => !seen.has(m.name));
			setExtra((before) => [...before, ...fresh]);
			setCursor(page.nextCursor);
		} catch {
			setFailed(true);
		} finally {
			setLoading(false);
		}
	};

	const total = Math.max(list.total, items.length);
	return (
		<div className="space-y-6">
			<ul className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
				{items.map((map, index) => (
					<li className="grid" key={map.name}>
						<MapCard eager={index < EAGER_CARDS} map={map} />
					</li>
				))}
			</ul>
			<div className="flex flex-col items-center gap-2">
				<p
					aria-live="polite"
					className="text-muted-foreground text-xs"
					role="status"
				>
					Showing <Num value={items.length} /> of <Num value={total} />
				</p>
				{cursor !== null && loading ? (
					<MoreSkeleton className="h-10 rounded-lg" label="Loading more maps" />
				) : null}
				{cursor === null || loading ? null : (
					<Button
						className="w-full sm:w-auto sm:min-w-48"
						onClick={loadMore}
						variant="secondary"
					>
						Load more
					</Button>
				)}
				{failed ? (
					<p className="text-destructive text-sm" role="alert">
						Couldn't load more maps. Try again.
					</p>
				) : null}
			</div>
		</div>
	);
}
