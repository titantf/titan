import type { Route } from "next";
import { notFound, permanentRedirect } from "next/navigation";

import { PROFILE_TABS_ID } from "@/config/profile-pages";
import { apiGetOrNull } from "@/lib/api";

export type OldPlayerSearch = Promise<
	Record<string, string | string[] | undefined>
>;

/** The address's own query, for the page it moved to. */
async function queryOf(search: OldPlayerSearch): Promise<string> {
	const params = await search;
	const query = new URLSearchParams();
	for (const [key, value] of Object.entries(params)) {
		for (const one of [value ?? []].flat()) {
			query.append(key, one);
		}
	}
	const text = query.toString();
	return text ? `?${text}` : "";
}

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
	const query = await queryOf(search);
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
