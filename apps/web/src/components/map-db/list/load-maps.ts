// Server-side data for /maps (imports next/headers through lib/api: server
// components only): GET /api/maps, a public read shared through Next's data
// cache (PUBLIC_READS), for the wall and the "New maps" shelf.
import type { MapList, MapSummary } from "@hype/contracts/maps";

import { ApiError, apiGetPublic } from "@/lib/api";
import type { MapListState } from "./url-state";
import { apiQuery, isFiltered } from "./url-state";

/** Maps on the "New maps" shelf. */
export const NEWEST_SHELF_SIZE = 10;

export type MapDatabaseData =
	| {
			ok: true;
			list: MapList;
			/** The "New maps" shelf; empty when it is not shown. */
			newest: MapSummary[];
	  }
	| { ok: false; message: string };

/** The shelf shows on the plain list only, and not when it repeats the wall. */
export function showsShelf(state: MapListState): boolean {
	return !isFiltered(state) && state.sort !== "newest";
}

const SHELF_QUERY = {
	...apiQuery({ mode: null, q: "", sort: "newest" }),
	limit: String(NEWEST_SHELF_SIZE),
};

/** Everything the map list needs for one URL state; never throws. */
export async function loadMapDatabase(
	state: MapListState
): Promise<MapDatabaseData> {
	try {
		const [list, newest] = await Promise.all([
			apiGetPublic<MapList>("/api/maps", apiQuery(state)),
			showsShelf(state)
				? apiGetPublic<MapList>("/api/maps", SHELF_QUERY)
				: null,
		]);
		return { list, newest: newest?.items ?? [], ok: true };
	} catch (error) {
		return {
			message:
				error instanceof ApiError
					? error.message
					: "The map list did not answer. Try again in a moment.",
			ok: false,
		};
	}
}
