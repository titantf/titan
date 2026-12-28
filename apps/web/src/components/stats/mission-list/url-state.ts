// The list of MvM missions (#4160) <-> its address: `/missions?q=&map=&tier=&
// mode=&waves=&records=&yours=&live=&sort=&group=&page=`. The API has the same
// names, so one query serves both.
import {
	MISSION_LIST_GROUPS,
	MISSION_LIST_RECORDS,
	MISSION_LIST_SORTS,
	MISSION_OWN_SORTS,
	MISSION_STATES,
	type MissionListGroup,
	type MissionListRecords,
	type MissionListSort,
	type MissionState,
} from "@hype/contracts/mission-list";
import {
	MISSION_RUN_MODES,
	type MissionRunMode,
} from "@hype/contracts/mission-runs";
import {
	MISSION_TIERS,
	type MissionTier,
} from "@hype/contracts/staff-map-pools";

import {
	listHref,
	type PageSearchParams,
	paramOf,
	searchQueryOf,
} from "@/lib/search-query";

/** What the list shows. "" is no choice. */
export interface MissionListState {
	group: MissionListGroup;
	/** Only what a server plays now. */
	live: "" | "1";
	map: string;
	mode: MissionRunMode | "";
	page: number;
	q: string;
	records: MissionListRecords | "";
	sort: MissionListSort;
	tier: MissionTier | "";
	waves: string;
	yours: MissionState | "";
}

/** Every filter off. */
export const NO_FILTERS = {
	live: "",
	map: "",
	mode: "",
	records: "",
	tier: "",
	waves: "",
	yours: "",
} as const satisfies Partial<MissionListState>;

export const DEFAULT_MISSION_LIST: MissionListState = {
	...NO_FILTERS,
	group: "map",
	page: 1,
	q: "",
	sort: "runs",
};

/** The API's limits (mission-list-schemas.ts). */
export const MISSION_SEARCH_MAX = 100;
const NUMBER_MAX = 1000;

const MAP_NAME = /^[\w.-]{1,100}$/;
const WHOLE = /^[1-9]\d{0,3}$/;

const MODES = Object.keys(MISSION_RUN_MODES) as MissionRunMode[];
const KEYS = Object.keys(DEFAULT_MISSION_LIST) as (keyof MissionListState)[];

const oneOf = <T extends string>(
	value: string,
	choices: readonly T[]
): T | "" => choices.find((choice) => choice === value) ?? "";

/** "1" to "1000", or "". */
const wholeNumber = (value: string): string =>
	WHOLE.test(value) && Number(value) <= NUMBER_MAX ? value : "";

/**
 * The choices of the address; one that cannot be is left out. What only a list
 * with a player has goes too when there is none, such as in a shared link.
 */
export function parseMissionList(
	params: PageSearchParams,
	hasPlayer: boolean
): MissionListState {
	const map = paramOf(params, "map").trim().toLowerCase();
	const sort = paramOf(params, "sort");
	return {
		group: oneOf(paramOf(params, "group"), MISSION_LIST_GROUPS) || "map",
		live: paramOf(params, "live") === "1" ? "1" : "",
		map: MAP_NAME.test(map) ? map : "",
		mode: oneOf(paramOf(params, "mode"), MODES),
		page: Number(wholeNumber(paramOf(params, "page")) || 1),
		q: searchQueryOf(params).slice(0, MISSION_SEARCH_MAX).trim(),
		records: oneOf(paramOf(params, "records"), MISSION_LIST_RECORDS),
		sort:
			oneOf(sort, MISSION_LIST_SORTS) ||
			(hasPlayer && oneOf(sort, MISSION_OWN_SORTS)) ||
			DEFAULT_MISSION_LIST.sort,
		tier: oneOf(paramOf(params, "tier"), MISSION_TIERS),
		waves: wholeNumber(paramOf(params, "waves")),
		yours: hasPlayer ? oneOf(paramOf(params, "yours"), MISSION_STATES) : "",
	};
}

/** The same choices for a link and for the API, without the defaults. */
export function missionListQuery(
	state: MissionListState
): Record<string, string> {
	return Object.fromEntries(
		KEYS.filter((key) => state[key] !== DEFAULT_MISSION_LIST[key])
			.toSorted()
			.map((key) => [key, String(state[key])])
	);
}

/** `base` with the state after `patch`, from its first page again. */
export const missionListHref = (
	base: string,
	state: MissionListState,
	patch: Partial<MissionListState> = {}
): string => listHref(base, missionListQuery({ ...state, page: 1, ...patch }));

/** The list of a player, or without one the list that everybody sees. */
export const missionListApi = (user: string | null): string =>
	user
		? `/api/social/profiles/${encodeURIComponent(user)}/missions/list`
		: "/api/stats/leaderboards/missions/list";
