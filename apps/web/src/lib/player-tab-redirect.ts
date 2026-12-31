import type { Route } from "next";
import { notFound, permanentRedirect } from "next/navigation";

import { PROFILE_TABS_ID } from "@/config/profile-pages";
import { apiGetOrNull } from "@/lib/api";
import { type PageSearchParams, wholeQueryOf } from "@/lib/search-query";

export type OldPlayerSearch = Promise<PageSearchParams>;

/**
 * /inventory/<player> and /collection/<player> are tabs of the profile now
 * (#3638). A SteamID64 moves on in the proxy (lib/addresses/profile.ts); this
 * is for the other names an old link may have: any SteamID format, the id of
 * the old site, or "me".
 */
export async function toPlayerTab(
	user: string,
	page: "collection" | "collection/checklist" | "collection/pets" | "inventory",
	search: OldPlayerSearch
): Promise<never> {
	const query = wholeQueryOf(await search);
	if (user === "me") {
		permanentRedirect(`/${page}${query}` as Route);
	}
	const player = await apiGetOrNull<{ steamId: string }>(
		"/api/inventory/resolve",
		{ q: user }
	);
	if (!player) {
		notFound();
	}
	permanentRedirect(
		`/u/${player.steamId}/${page}${query}#${PROFILE_TABS_ID}` as Route
	);
}
