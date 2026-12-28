// The Deathrun records (#4164): their address and what the list is narrowed to.
import {
	DEATHRUN_GROUPS,
	DEATHRUN_RUNS,
	DEATHRUN_SORTS,
	type DeathrunGroup,
	type DeathrunRuns,
	type DeathrunSort,
} from "@hype/contracts/deathrun";
import { type ListOption, pickFilter } from "@hype/contracts/list-options";
import { SEARCH_QUERY_MAX } from "@hype/contracts/search-words";
import type { Route } from "next";

import { pageParam } from "@/components/support/page-links";
import { DEATHRUN_HREF } from "@/config/leaderboard-pages";
import {
	listHref,
	type PageSearchParams,
	paramOf,
	searchQueryOf,
} from "@/lib/search-query";

export const DEATHRUN_PATH = DEATHRUN_HREF as Route;

const optionsOf = <T extends string>(words: Record<T, string>) =>
	(Object.keys(words) as T[]).map(
		(value): ListOption<T> => ({ label: words[value], value })
	);

export const GROUP_OPTIONS = optionsOf<DeathrunGroup>(DEATHRUN_GROUPS);
export const RUNS_OPTIONS = optionsOf<DeathrunRuns>(DEATHRUN_RUNS);
export const SORT_OPTIONS = optionsOf<DeathrunSort>(DEATHRUN_SORTS);

/** What the records are narrowed to: "" is no choice. */
export interface DeathrunView {
	group: DeathrunGroup | "";
	map: string;
	page: number;
	/** A player or a map. */
	q: string;
	runs: DeathrunRuns | "";
	/** A server's id. */
	server: string;
	sort: DeathrunSort | "";
}

const MAP_NAME = /^[\w.-]{1,100}$/;
const SERVER_ID = /^[a-f\d]{24}$/i;
const MAX_PAGE = 1000;

/** The choices of the address. One that cannot be is left out. */
export function deathrunView(params: PageSearchParams): DeathrunView {
	const map = paramOf(params, "map").toLowerCase();
	const server = paramOf(params, "server");
	return {
		group: pickFilter(paramOf(params, "group"), GROUP_OPTIONS) ?? "",
		map: MAP_NAME.test(map) ? map : "",
		page: Math.min(pageParam(paramOf(params, "page")), MAX_PAGE),
		q: searchQueryOf(params).slice(0, SEARCH_QUERY_MAX),
		runs: pickFilter(paramOf(params, "runs"), RUNS_OPTIONS) ?? "",
		server: SERVER_ID.test(server) ? server.toLowerCase() : "",
		sort: pickFilter(paramOf(params, "sort"), SORT_OPTIONS) ?? "",
	};
}

/** The order without a choice, as the API has it: times of one map compare. */
export const usualSort = ({ map }: Pick<DeathrunView, "map">): DeathrunSort =>
	map ? "fastest" : "newest";

/** The same choices for the API and for a link; the first page has no number. */
export function deathrunQuery(
	view: Partial<DeathrunView>
): Record<string, string> {
	const { page = 1, ...picked } = view;
	return Object.fromEntries(
		Object.entries({ ...picked, page: page > 1 ? String(page) : "" }).filter(
			(entry): entry is [string, string] => Boolean(entry[1])
		)
	);
}

export const deathrunHref = (view: Partial<DeathrunView> = {}): Route =>
	listHref(DEATHRUN_PATH, deathrunQuery(view));

/** Whether a search or a filter is set, so that an empty list has a cause. */
export const isNarrowed = ({
	group,
	map,
	q,
	runs,
	server,
}: DeathrunView): boolean => Boolean(group || map || q || runs || server);
