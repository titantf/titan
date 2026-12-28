"use client";

// The shared search, filter and sort bar (#1771) over the MvM missions (#4160).
import { mapNames } from "@hype/contracts/map-names";
import type {
	MissionList,
	MissionListRecords,
	MissionListSort,
	MissionState,
} from "@hype/contracts/mission-list";
import {
	MISSION_RUN_MODES,
	type MissionRunMode,
} from "@hype/contracts/mission-runs";
import {
	MISSION_TIER_LABELS,
	type MissionTier,
} from "@hype/contracts/staff-map-pools";
import { useCallback, useMemo } from "react";

import { ListBar, type ListFilter } from "@/components/items/picker/list-bar";
import { sortList } from "@/components/items/picker/list-sort";
import { prettyMap } from "@/components/servers/rotation-model";
import { RememberedReset } from "@/components/site/remembered-list";
import { countLabel } from "@/lib/format";

import {
	DEFAULT_MISSION_LIST,
	MISSION_SEARCH_MAX,
	type MissionListState,
	NO_FILTERS,
} from "./url-state";

/** Shows the list after `patch`, from its first page. */
export type MissionNavigate = (
	patch: Partial<MissionListState>,
	options?: { replace?: boolean }
) => void;

type Names = Readonly<Record<string, string>>;

const RECORD_NAMES: Record<MissionListRecords, string> = {
	with: "Has times",
	without: "No times yet",
};
const STATE_NAMES: Record<MissionState, string> = {
	chests: "Chests missing",
	complete: "Complete",
	stars: "Not 5 stars yet",
	unfinished: "Not finished",
};

interface SortChoice {
	label: string;
	value: MissionListSort;
}

const SORTS: readonly SortChoice[] = [
	{ label: "Most runs", value: "runs" },
	{ label: "Newest record", value: "newest" },
	{ label: "Best time", value: "time" },
	{ label: "Fewest waves", value: "waves" },
	{ label: "Difficulty", value: "tier" },
	{ label: "Name (A to Z)", value: "name" },
];

const ownSorts = (whose: string): SortChoice[] => [
	{ label: "Closest to the next star", value: "next" },
	{ label: `${whose} stars`, value: "stars" },
	{ label: `${whose} rank`, value: "rank" },
];

const named = (names: Names) => (value: string) => names[value] ?? value;

/** Every map's name, also one that shares its name with another version. */
const useMapNames = (maps: MissionList["facets"]["map"]) =>
	useMemo(() => mapNames(maps.map(({ value }) => value)), [maps]);

function missionFilters(
	facets: MissionList["facets"],
	names: ReadonlyMap<string, string>,
	{ hasPlayer, state }: { hasPlayer: boolean; state: MissionListState },
	navigate: MissionNavigate
): ListFilter[] {
	const nameOf = (map: string) => names.get(map) ?? prettyMap(map);
	const filters: ListFilter[] = [
		{
			anyLabel: "All maps",
			display: nameOf,
			facets: facets.map.toSorted((a, b) =>
				nameOf(a.value).localeCompare(nameOf(b.value), "en", { numeric: true })
			),
			label: "Map",
			onChange: (map) => navigate({ map }),
			value: state.map,
		},
		{
			anyLabel: "Any difficulty",
			display: named(MISSION_TIER_LABELS),
			facets: facets.tier,
			label: "Difficulty",
			onChange: (tier) => navigate({ tier: tier as MissionTier | "" }),
			value: state.tier,
		},
		{
			anyLabel: "Any mode",
			display: named(MISSION_RUN_MODES),
			facets: facets.mode,
			label: "Mode",
			onChange: (mode) => navigate({ mode: mode as MissionRunMode | "" }),
			value: state.mode,
		},
		{
			anyLabel: "Any number of waves",
			display: (waves) => countLabel(Number(waves), "wave"),
			facets: facets.waves,
			label: "Waves",
			onChange: (waves) => navigate({ waves }),
			value: state.waves,
		},
		{
			anyLabel: "With or without times",
			display: named(RECORD_NAMES),
			facets: facets.records,
			label: "Records",
			onChange: (records) =>
				navigate({ records: records as MissionListRecords | "" }),
			value: state.records,
		},
	];
	if (hasPlayer) {
		filters.push({
			anyLabel: "All missions",
			display: named(STATE_NAMES),
			facets: facets.yours,
			label: "Progress",
			onChange: (yours) => navigate({ yours: yours as MissionState | "" }),
			value: state.yours,
		});
	}
	return filters;
}

export function MissionToolbar({
	list: { facets, own, total },
	navigate,
	state,
}: {
	list: Pick<MissionList, "facets" | "own" | "total">;
	navigate: MissionNavigate;
	state: MissionListState;
}) {
	const names = useMapNames(facets.map);
	const search = useCallback(
		(q: string) => navigate({ q }, { replace: true }),
		[navigate]
	);
	const sorts = own
		? [...SORTS, ...ownSorts(own.owner.isOwner ? "My" : "Their")]
		: SORTS;
	return (
		<ListBar
			action={<RememberedReset />}
			filters={missionFilters(
				facets,
				names,
				{ hasPlayer: own !== null, state },
				navigate
			)}
			noun="missions"
			onClear={() =>
				navigate({ ...NO_FILTERS, group: DEFAULT_MISSION_LIST.group })
			}
			pills={[
				{
					label: "Played now",
					on: state.live === "1",
					onChange: (on) => navigate({ live: on ? "1" : "" }),
				},
				{
					label: "One list",
					on: state.group === "none",
					onChange: (on) => navigate({ group: on ? "none" : "map" }),
				},
			]}
			search={{
				label: "Search missions",
				max: MISSION_SEARCH_MAX,
				onChange: search,
				placeholder: "Search map or mission",
				remote: true,
				value: state.q,
			}}
			shown={total}
			sort={{
				...sortList(sorts),
				onChange: (sort) => navigate({ sort: sort as MissionListSort }),
				value: state.sort,
			}}
		/>
	);
}
