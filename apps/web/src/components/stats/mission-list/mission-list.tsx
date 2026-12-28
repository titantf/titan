"use client";

// The MvM missions (#4160) under their search, filters and sort, a page at a
// time from the server. The page of everybody and the profile tab share it.
import { mapNames } from "@hype/contracts/map-names";
import type { MissionList } from "@hype/contracts/mission-list";
import { cn } from "@hype/ui/lib/utils";
import {
	type InfiniteData,
	keepPreviousData,
	type UseInfiniteQueryResult,
	useInfiniteQuery,
} from "@tanstack/react-query";
import { useMemo } from "react";

import { ListLine, NoMatch } from "@/components/items/picker/list-bar";
import { prettyMap } from "@/components/servers/rotation-model";
import type { ServerView } from "@/components/servers/types";
import { useLiveServers } from "@/components/servers/use-live-servers";
import {
	InfiniteEnd,
	nextPageParam,
	uniqueItems,
} from "@/components/site/infinite-list";
import { QueryError } from "@/components/site/query-state";
import { LoadingPart, SKULLET_BLOCK } from "@/components/site/skullet";
import { api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";

import { MissionCard } from "../mission-book/book-mission";
import { liveMissions } from "../mission-book/live-missions";
import { MapSection, MISSION_GRID } from "./map-section";
import { type MissionNavigate, MissionToolbar } from "./mission-toolbar";
import {
	type MissionListState,
	missionListApi,
	missionListHref,
	missionListQuery,
	NO_FILTERS,
} from "./url-state";

/** How long a loaded page stays as it is (the API's own cache). */
const FRESH_MS = 60_000;
const NO_SERVERS: readonly ServerView[] = [];

export type MissionListResult = UseInfiniteQueryResult<
	InfiniteData<MissionList>
>;

/**
 * The list for one address, endless (#873). `first` is the page that came with
 * the page; without it the old list stays until the new one is here.
 */
export function useMissionList(
	user: string | null,
	state: MissionListState,
	first?: MissionList
): MissionListResult {
	const query = missionListQuery(state);
	return useInfiniteQuery({
		getNextPageParam: nextPageParam,
		initialData: first
			? { pageParams: [first.page], pages: [first] }
			: undefined,
		initialPageParam: state.page,
		placeholderData: keepPreviousData,
		queryFn: ({ pageParam }) =>
			api.get<MissionList>(missionListApi(user), {
				...query,
				page: String(pageParam),
			}),
		queryKey: ["stats", "mission-list", user, query],
		staleTime: FRESH_MS,
	});
}

/** Until the first page is here, or when it did not come. */
export function NoMissionList({
	query: { error, refetch },
}: {
	query: Pick<MissionListResult, "error" | "refetch">;
}) {
	return error ? (
		<QueryError
			error={error}
			onRetry={() => refetch()}
			title="Couldn't load the missions"
		/>
	) : (
		<LoadingPart label="Loading the missions" loading>
			<div className="space-y-3">
				<div className="h-24 rounded-lg" {...SKULLET_BLOCK} />
				<div className="h-72 rounded-xl" {...SKULLET_BLOCK} />
				<div className="h-72 rounded-xl" {...SKULLET_BLOCK} />
			</div>
		</LoadingPart>
	);
}

/** The missions themselves: under their maps, or in one list. */
export function MissionItems({
	pages,
	servers,
}: {
	pages: readonly MissionList[];
	servers: readonly ServerView[];
}) {
	const items = useMemo(() => uniqueItems(pages, ({ id }) => id), [pages]);
	const maps = useMemo(
		() =>
			uniqueItems(
				pages.map((page) => ({ items: page.maps })),
				({ map }) => map
			),
		[pages]
	);
	const live = useMemo(() => liveMissions(items, servers), [items, servers]);
	const [first] = pages;
	const names = useMemo(
		() => mapNames((first?.facets.map ?? []).map(({ value }) => value)),
		[first]
	);
	const nameOf = (map: string) => names.get(map) ?? prettyMap(map);
	if (maps.length > 0) {
		return (
			<div className="space-y-3">
				{maps.map((map) => (
					<MapSection
						hasPlayer={Boolean(first?.own)}
						key={map.map}
						live={live}
						map={map}
						missions={items.filter((mission) => mission.map === map.map)}
						name={nameOf(map.map)}
					/>
				))}
			</div>
		);
	}
	return (
		<section aria-label="Missions" className="rounded-xl bg-tint p-3 sm:p-4">
			<h2 className="sr-only">Missions</h2>
			<ul className={MISSION_GRID}>
				{items.map((mission) => (
					<li className="flex min-w-0" key={mission.id}>
						<MissionCard
							hasPlayer={Boolean(first?.own)}
							mapName={nameOf(mission.map)}
							mission={mission}
							server={live.get(mission.id)}
						/>
					</li>
				))}
			</ul>
		</section>
	);
}

/** The bar, the count, the missions and the way to more of them. */
export function MissionListView({
	base,
	navigate,
	pages,
	pending,
	query,
	state,
}: {
	/** The page's own path, for the link to the next page. */
	base: string;
	navigate: MissionNavigate;
	pages: readonly [MissionList, ...MissionList[]];
	/** A new list is on its way. */
	pending: boolean;
	query: MissionListResult;
	state: MissionListState;
}) {
	const servers = useLiveServers()?.servers;
	const [first] = pages;
	const last = pages.at(-1) ?? first;
	const shown = pages.reduce((sum, { items }) => sum + items.length, 0);
	return (
		<div className="space-y-3">
			<div className="space-y-2">
				<MissionToolbar list={first} navigate={navigate} state={state} />
				<ListLine status={countLabel(first.total, "mission")} />
			</div>
			<div
				aria-busy={pending}
				className={cn(
					"transition-opacity motion-reduce:transition-none",
					pending && "opacity-60"
				)}
			>
				{shown === 0 ? (
					<NoMatch
						onClear={() => navigate({ ...NO_FILTERS, q: "" })}
						title="No mission matches"
					/>
				) : (
					<>
						<MissionItems pages={pages} servers={servers ?? NO_SERVERS} />
						<InfiniteEnd
							count={shown}
							nextHref={missionListHref(base, state, { page: last.page + 1 })}
							noun="missions"
							query={query}
							skeletonClassName="h-72 rounded-xl"
						/>
					</>
				)}
			</div>
		</div>
	);
}
