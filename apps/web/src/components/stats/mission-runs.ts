// The finished MvM runs (#1893): their addresses, what the list is narrowed
// to, and the words about a run.
import { type ListOption, pickFilter } from "@hype/contracts/list-options";
import {
	MISSION_CLASSES,
	MISSION_UNRANKED_REASONS,
	type MissionClass,
	type MissionRunDetail,
	type MissionRunItem,
	type MissionRunMode,
	type MissionRunSort,
	type MissionRunTry,
	missionRunMode,
} from "@hype/contracts/mission-runs";
import {
	MISSION_TIME_GROUPS,
	type MissionTimeMission,
} from "@hype/contracts/mission-times";
import { SEARCH_QUERY_MAX } from "@hype/contracts/search-words";
import {
	MISSION_TIER_LABELS,
	MISSION_TIERS,
	type MissionTier,
} from "@hype/contracts/staff-map-pools";
import type { Route } from "next";

import { prettyMap } from "@/components/servers/rotation-model";
import { titleCase } from "@/components/servers/utils";
import { pageParam } from "@/components/support/page-links";
import {
	listHref,
	type PageSearchParams,
	paramOf,
	searchQueryOf,
} from "@/lib/search-query";

import { invalidText, MISSION_TIMES_PATH } from "./mission-times";

/** Every finished run, to search. */
export const MISSION_RUNS_PATH = `${MISSION_TIMES_PATH}/runs` as Route;

/** The page of one run: the address to share. */
export const missionRunHref = (id: string): Route =>
	`${MISSION_TIMES_PATH}/run/${id}` as Route;

export const TIER_OPTIONS: ListOption<MissionTier>[] = MISSION_TIERS.map(
	(value) => ({ label: MISSION_TIER_LABELS[value], value })
);

/** The groups that have a board of their own, in the order of its chips. */
export const MODE_OPTIONS: ListOption<MissionRunMode>[] =
	MISSION_TIME_GROUPS.map(({ extended, label, x1000 }) => ({
		label,
		value: missionRunMode(x1000, extended),
	}));

export const modeLabel = (mode: MissionRunMode): string =>
	MODE_OPTIONS.find((option) => option.value === mode)?.label ?? mode;

export const CLASS_OPTIONS: ListOption<MissionClass>[] = MISSION_CLASSES.map(
	(value) => ({ label: titleCase(value), value })
);

const NEWEST: ListOption<MissionRunSort> = { label: "Newest", value: "newest" };
const MOST_STARS: ListOption<MissionRunSort> = {
	label: "Most stars",
	value: "stars",
};

/** The orders of the list: the times of two missions do not compare. */
export const runSortOptions = (
	mission: string
): ListOption<MissionRunSort>[] => [
	NEWEST,
	...(mission ? [{ label: "Fastest", value: "fastest" as const }] : []),
	MOST_STARS,
];

/** What the list of runs is narrowed to: "" is no choice. */
export interface MissionRunsView {
	class: MissionClass | "";
	/** The runs that do not count too. */
	invalid: boolean;
	map: string;
	/** The popfile name of a mission. */
	mission: string;
	mode: MissionRunMode | "";
	page: number;
	/** A player, a map or a mission. */
	q: string;
	/** A server's id. */
	server: string;
	sort: MissionRunSort;
	/** The number of players at the finish. */
	team: string;
	tier: MissionTier | "";
}

const MAP_NAME = /^[\w.-]{1,100}$/;
const SERVER_ID = /^[a-f\d]{24}$/i;
const TEAM_SIZE = /^(?:[1-9]|10)$/;
const MAX_PAGE = 1000;

/** The choices of the address. One that cannot be is left out. */
export function missionRunsView(params: PageSearchParams): MissionRunsView {
	const map = paramOf(params, "map").toLowerCase();
	const picked = paramOf(params, "mission").toLowerCase();
	const mission = MAP_NAME.test(picked) ? picked : "";
	const server = paramOf(params, "server");
	const team = paramOf(params, "team");
	return {
		class: pickFilter(paramOf(params, "class"), CLASS_OPTIONS) ?? "",
		invalid: paramOf(params, "invalid") === "1",
		map: MAP_NAME.test(map) ? map : "",
		mission,
		mode: pickFilter(paramOf(params, "mode"), MODE_OPTIONS) ?? "",
		page: Math.min(pageParam(paramOf(params, "page")), MAX_PAGE),
		q: searchQueryOf(params).slice(0, SEARCH_QUERY_MAX),
		server: SERVER_ID.test(server) ? server.toLowerCase() : "",
		sort:
			pickFilter(paramOf(params, "sort"), runSortOptions(mission)) ??
			NEWEST.value,
		team: TEAM_SIZE.test(team) ? team : "",
		tier: pickFilter(paramOf(params, "tier"), TIER_OPTIONS) ?? "",
	};
}

/** The same choices for the API and for a link, without the defaults. */
export function missionRunsQuery(
	view: Partial<MissionRunsView>
): Record<string, string> {
	const { invalid, page = 1, sort, ...picked } = view;
	return Object.fromEntries(
		Object.entries({
			...picked,
			invalid: invalid ? "1" : "",
			page: page > 1 ? String(page) : "",
			sort: sort === NEWEST.value ? "" : sort,
		}).filter((entry): entry is [string, string] => Boolean(entry[1]))
	);
}

export const missionRunsHref = (view: Partial<MissionRunsView> = {}): Route =>
	listHref(MISSION_RUNS_PATH, missionRunsQuery(view));

/** What the time of a run is: before the ranked rules it had the breaks in it. */
export const timeLabel = ({
	status,
}: Pick<MissionRunItem, "status">): string =>
	status === "older" ? "Whole run" : "Time";

/** Why a run has no place on the boards; `null` for a ranked one. */
export function unrankedText({
	invalid,
	status,
	unranked,
}: Pick<MissionRunItem, "invalid" | "status" | "unranked">): string | null {
	switch (status) {
		case "invalid":
			return invalid ? `Invalid: ${invalidText(invalid)}` : "Invalid";
		case "older":
			return "From before the ranked rules";
		case "unranked":
			return unranked
				? `Not ranked: ${MISSION_UNRANKED_REASONS[unranked]}`
				: "Not ranked";
		default:
			return null;
	}
}

/** A wave of an opened run with all its tries. */
export interface PlayedWave {
	lost: number;
	tries: MissionRunTry[];
	wave: number;
	/** The try that won it; absent when the team never did. */
	won?: MissionRunTry;
}

/** The tries of a run by wave, in order. */
export function playedWaves({
	tries,
}: Pick<MissionRunDetail, "tries">): PlayedWave[] {
	const waves = new Map<number, PlayedWave>();
	for (const one of tries) {
		const wave = waves.get(one.wave) ?? { lost: 0, tries: [], wave: one.wave };
		wave.tries.push(one);
		if (one.won) {
			wave.won = one;
		} else {
			wave.lost += 1;
		}
		waves.set(one.wave, wave);
	}
	return [...waves.values()].sort((a, b) => a.wave - b.wave);
}

/** The missions to step through, and the ones next to the shown one. */
interface MissionSteps {
	list: MissionTimeMission[];
	next: MissionTimeMission | null;
	previous: MissionTimeMission | null;
}

/**
 * The missions of the shown one's map and every mission with a time, by map:
 * so one that is alone on its map still leads somewhere.
 */
export function missionSteps(
	shown: MissionTimeMission,
	sameMap: readonly MissionTimeMission[],
	timed: readonly MissionTimeMission[]
): MissionSteps {
	const own = sameMap.some(({ id }) => id === shown.id)
		? sameMap
		: [shown, ...sameMap];
	const list = [
		...own,
		...timed.filter(({ map }) => map !== shown.map),
	].toSorted((a, b) =>
		prettyMap(a.map).localeCompare(prettyMap(b.map), "en", { numeric: true })
	);
	const at = list.findIndex(({ id }) => id === shown.id);
	return {
		list,
		next: list[at + 1] ?? null,
		previous: list[at - 1] ?? null,
	};
}
