// The search and filters of the robots that carry a weapon (#4586), as they
// stand in the address of its page and in the question to the API.
import { WEAPONDEX_PATH } from "@hype/contracts/weapons/dex";

import {
	cutWords,
	listHref,
	type PageSearchParams,
	paramOf,
} from "@/lib/search-query";

/** The longest robot name to search for. */
export const ROBOT_SEARCH_MAX = 60;
/** Longer than the id of any map or mission. */
const ID_MAX = 100;

export interface RobotFilters {
	/** Only the robots that can drop it. */
	drops: boolean;
	/** The id of a map; "" for all. */
	map: string;
	/** The id of a mission; "" for all. */
	mission: string;
	/** Part of the robot's name. */
	robot: string;
}

export const NO_ROBOT_FILTERS: RobotFilters = {
	drops: false,
	map: "",
	mission: "",
	robot: "",
};

export const parseRobotFilters = (params: PageSearchParams): RobotFilters => ({
	drops: paramOf(params, "drops") === "yes",
	map: cutWords(paramOf(params, "map").trim(), ID_MAX),
	mission: cutWords(paramOf(params, "mission").trim(), ID_MAX),
	robot: cutWords(paramOf(params, "robot").trim(), ROBOT_SEARCH_MAX),
});

/** Only the filters that are on. */
export function robotsQuery({
	drops,
	map,
	mission,
	robot,
}: RobotFilters): Record<string, string> {
	const all = { drops: drops ? "yes" : "", map, mission, robot };
	return Object.fromEntries(Object.entries(all).filter(([, value]) => value));
}

export const weaponApi = (slug: string): string =>
	`/api/weapons/${encodeURIComponent(slug)}`;

export const robotsApi = (slug: string): string => `${weaponApi(slug)}/robots`;

/** The page of the weapon with these filters. */
export const robotsHref = (slug: string, filters: RobotFilters): string =>
	listHref(`${WEAPONDEX_PATH}/${slug}`, robotsQuery(filters));
