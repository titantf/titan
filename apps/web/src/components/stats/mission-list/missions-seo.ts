// The title, description and address of /missions for search and shared links.
import type { Metadata } from "next";

import { prettyMap } from "@/components/servers/rotation-model";
import { pageMetadata } from "@/lib/seo";

import { MISSIONS_PATH, missionMapHref } from "../mission-path";
import type { MissionListData } from "./load-missions";

export const MISSIONS_TITLE = "MvM missions";

/**
 * `data` is the list of the map in the address, `null` without one. The map is
 * named unless the list says that it has no missions: any text can be in the
 * address, so such a page keeps the general title and stays out of search.
 */
export function missionsSeo(
	data: Pick<MissionListData, "first" | "state"> | null
): Metadata {
	const map = data?.state.map;
	const unknown = data?.first?.total === 0;
	if (map && !unknown) {
		return pageMetadata({
			description: `The Mann vs. Machine missions of ${prettyMap(map)} on Titan's Team Fortress 2 servers, with their best times.`,
			path: missionMapHref(map),
			title: `${prettyMap(map)}: ${MISSIONS_TITLE}`,
		});
	}
	return pageMetadata({
		description:
			"Every MvM mission played on Titan with its fastest team, and your own stars, times and chests on each.",
		noindex: unknown,
		path: MISSIONS_PATH,
		title: MISSIONS_TITLE,
	});
}
