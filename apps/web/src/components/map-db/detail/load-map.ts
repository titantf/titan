// Server-side data for /maps/[map] (imports next/headers through lib/api:
// server components only): GET /api/maps/:name, a public read shared
// through Next's data cache (PUBLIC_READS), and the live servers running the
// map from the server browser's feed (GET /api/servers), the servers with it in
// their rotation (GET /api/servers/rotations), and the records of a Deathrun map.
import type { DeathrunRecordList } from "@hype/contracts/deathrun";
import type { MapDetail } from "@hype/contracts/maps";
import { modeOfMap } from "@hype/contracts/maps-limits";
import type { ServerRotations } from "@hype/contracts/server-rotation";
import { cache } from "react";

import type { BrowserResponse, ServerView } from "@/components/servers/types";
import { apiGet, apiGetPublic, apiGetPublicOrNull } from "@/lib/api";
import { optionalRead } from "@/lib/optional-read";

import { serversOnMap, serversRotating } from "./view-model";

export interface LoadedMap {
	/** The fastest runners; null on another kind of map or without an answer. */
	deathrun: DeathrunRecordList | null;
	detail: MapDetail;
	/** Servers with the map in their rotation; null when a list did not answer. */
	rotating: ServerView[] | null;
	/** Live servers running the map; null when the server list did not answer. */
	servers: ServerView[] | null;
}

/** The records of a Deathrun map; null for every other map. */
const deathrunOf = (map: string): Promise<DeathrunRecordList | null> | null =>
	modeOfMap(map) === "deathrun"
		? optionalRead(
				apiGetPublic<DeathrunRecordList>("/api/stats/leaderboards/deathrun", {
					map: map.toLowerCase(),
				})
			)
		: null;

/**
 * The map's page and its live servers; null for a map the API does not know
 * (404) or a name that cannot be a map (400). A failing or slow server list
 * leaves the page up without its servers. Cached per request (metadata and page).
 */
export const loadMap = cache(async function loadMapPage(
	map: string
): Promise<LoadedMap | null> {
	const [detail, browser, rotations, deathrun] = await Promise.all([
		apiGetPublicOrNull<MapDetail>(`/api/maps/${encodeURIComponent(map)}`),
		optionalRead(apiGet<BrowserResponse>("/api/servers")),
		optionalRead(apiGet<ServerRotations>("/api/servers/rotations")),
		deathrunOf(map),
	]);
	if (!detail) {
		return null;
	}
	return {
		deathrun,
		detail,
		rotating:
			browser && rotations
				? serversRotating(browser.servers, rotations.servers, detail.name)
				: null,
		servers: browser ? serversOnMap(browser.servers, detail.name) : null,
	};
});
