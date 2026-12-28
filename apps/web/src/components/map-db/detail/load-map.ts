// Server-side data for /maps/[map] (imports next/headers through lib/api:
// server components only): GET /api/maps/:name, a public read shared
// through Next's data cache (PUBLIC_READS), and the live servers running the
// map from the server browser's feed (GET /api/servers), and the servers with
// it in their rotation (GET /api/servers/rotations).
import type { MapDetail } from "@hype/contracts/maps";
import type { ServerRotations } from "@hype/contracts/server-rotation";
import { cache } from "react";

import type { BrowserResponse, ServerView } from "@/components/servers/types";
import { apiGet, apiGetPublicOrNull } from "@/lib/api";
import { optionalRead } from "@/lib/optional-read";

import { serversOnMap, serversRotating } from "./view-model";

export interface LoadedMap {
	detail: MapDetail;
	/** Servers with the map in their rotation; null when a list did not answer. */
	rotating: ServerView[] | null;
	/** Live servers running the map; null when the server list did not answer. */
	servers: ServerView[] | null;
}

/**
 * The map's page and its live servers; null for a map the API does not know
 * (404) or a name that cannot be a map (400). A failing or slow server list
 * leaves the page up without its servers. Cached per request (metadata and page).
 */
export const loadMap = cache(async function loadMapPage(
	map: string
): Promise<LoadedMap | null> {
	const [detail, browser, rotations] = await Promise.all([
		apiGetPublicOrNull<MapDetail>(`/api/maps/${encodeURIComponent(map)}`),
		optionalRead(apiGet<BrowserResponse>("/api/servers")),
		optionalRead(apiGet<ServerRotations>("/api/servers/rotations")),
	]);
	if (!detail) {
		return null;
	}
	return {
		detail,
		rotating:
			browser && rotations
				? serversRotating(browser.servers, rotations.servers, detail.name)
				: null,
		servers: browser ? serversOnMap(browser.servers, detail.name) : null,
	};
});
