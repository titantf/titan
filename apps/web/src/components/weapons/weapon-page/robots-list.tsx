"use client";

// The robots that carry a weapon (#4586), under their search and filters, a
// page at a time. The address follows the filters, so a view can be shared.
import type {
	WeaponDexMissionsResponse,
	WeaponRobot,
	WeaponRobotsResponse,
} from "@hype/contracts/weapons/dex";
import { cn } from "@hype/ui/lib/utils";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import {
	ListBar,
	type ListFilter,
	ListLine,
	NoMatch,
} from "@/components/items/picker/list-bar";
import { InfiniteEnd, uniqueItems } from "@/components/site/infinite-list";
import { QueryError } from "@/components/site/query-state";
import {
	RememberedList,
	RememberedReset,
} from "@/components/site/remembered-list";
import { LoadingPart, SKULLET_BLOCK } from "@/components/site/skullet";
import { countLabel } from "@/lib/format";

import {
	NO_ROBOT_FILTERS,
	parseRobotFilters,
	ROBOT_SEARCH_MAX,
	type RobotFilters,
	robotsHref,
} from "./robot-filters";
import { RobotRow } from "./robot-row";
import { useWeaponMissions, useWeaponRobots } from "./use-weapon-robots";

const NO_CHOICES: WeaponDexMissionsResponse = { maps: [], missions: [] };

/** All a row shows: the API sends no two that are the same (#6476). */
const robotKey = (robot: WeaponRobot): string =>
	[
		robot.mission.id,
		robot.name,
		robot.cls,
		robot.giant,
		robot.use,
		robot.waves,
		robot.title,
		robot.noDrop,
		...robot.stats.map(({ text }) => text),
	].join("|");

/** Maps, and the missions of the chosen map. */
function filterMenus(
	{ maps, missions }: WeaponDexMissionsResponse,
	{ map, mission }: RobotFilters,
	set: (patch: Partial<RobotFilters>) => void
): ListFilter[] {
	const mapNames = new Map(maps.map(({ id, title }) => [id, title]));
	const missionNames = new Map(missions.map(({ id, name }) => [id, name]));
	return [
		{
			anyLabel: "All maps",
			display: (id) => mapNames.get(id) ?? id,
			facets: maps.map(({ id }) => ({ value: id })),
			label: "Map",
			// A mission is of one map: another map has none of it.
			onChange: (next) => set({ map: next, mission: "" }),
			value: map,
		},
		{
			anyLabel: "All missions",
			display: (id) => missionNames.get(id) ?? id,
			facets: missions
				.filter((one) => !map || one.map === map)
				.map(({ id }) => ({ value: id })),
			label: "Mission",
			onChange: (next) => set({ mission: next }),
			value: mission,
		},
	];
}

/** Until the first page is here, or when it did not come. */
function NoList({ error, onRetry }: { error: unknown; onRetry: () => void }) {
	return error ? (
		<QueryError
			error={error}
			onRetry={onRetry}
			title="Couldn't load the robots"
		/>
	) : (
		<LoadingPart label="Loading the robots" loading>
			<div className="grid gap-3 lg:grid-cols-2">
				<div className="h-28 rounded-lg" {...SKULLET_BLOCK} />
				<div className="h-28 rounded-lg" {...SKULLET_BLOCK} />
			</div>
		</LoadingPart>
	);
}

export function RobotsList({
	first,
	initialFilters,
	slug,
}: {
	/** The first page for `initialFilters`; null when the server had none. */
	first: WeaponRobotsResponse | null;
	initialFilters: RobotFilters;
	slug: string;
}) {
	// Not from the server: Back brings the page as it was first sent, while
	// the address has the choices made since.
	const params = useSearchParams();
	const [filters, setFilters] = useState(() =>
		parseRobotFilters(Object.fromEntries(params))
	);
	const href = robotsHref(slug, filters);
	const isFirst = href === robotsHref(slug, initialFilters);
	const query = useWeaponRobots(slug, filters, isFirst ? first : null);
	const choices = useWeaponMissions().data ?? NO_CHOICES;

	useEffect(() => {
		window.history.replaceState(null, "", `${href}${window.location.hash}`);
	}, [href]);

	/** Shows the saved filters, or none. */
	const open = (address: string) => {
		const asked = new URL(address, window.location.origin).searchParams;
		setFilters(parseRobotFilters(Object.fromEntries(asked)));
	};
	const set = (patch: Partial<RobotFilters>) =>
		setFilters((before) => ({ ...before, ...patch }));
	const clear = () => setFilters(NO_ROBOT_FILTERS);

	const pages = query.data?.pages;
	const robots = useMemo(
		() =>
			uniqueItems(
				pages?.map((page) => ({ items: page.robots })),
				robotKey
			),
		[pages]
	);
	const total = pages?.[0]?.total;
	return (
		// Only the switch is kept: a map or a mission of another weapon would
		// leave this one's list empty.
		<RememberedList
			choices="drops map mission robot"
			className="mt-3 block space-y-3"
			go={open}
			name="weapon-robots"
			notKept="map mission robot"
		>
			<ListBar
				action={<RememberedReset />}
				filters={filterMenus(choices, filters, set)}
				noun="robots"
				onClear={clear}
				pills={[
					{
						label: "Can drop it",
						on: filters.drops,
						onChange: (drops) => set({ drops }),
					},
				]}
				search={{
					label: "Search the robots",
					max: ROBOT_SEARCH_MAX,
					onChange: (robot) => set({ robot }),
					placeholder: "Robot name",
					remote: true,
					value: filters.robot,
				}}
				shown={total}
			/>
			{total === undefined ? (
				<NoList error={query.error} onRetry={() => query.refetch()} />
			) : (
				<div
					aria-busy={query.isPlaceholderData}
					className={cn(
						"space-y-3 transition-opacity motion-reduce:transition-none",
						query.isPlaceholderData && "opacity-60"
					)}
				>
					<ListLine status={countLabel(total, "robot")} />
					{robots.length === 0 ? (
						<NoMatch onClear={clear} title="No robot matches" />
					) : (
						<>
							<ul
								aria-label="Robots that carry it"
								className="grid gap-3 lg:grid-cols-2"
							>
								{robots.map((robot) => (
									<RobotRow key={robotKey(robot)} robot={robot} />
								))}
							</ul>
							<InfiniteEnd
								count={robots.length}
								noun="robots"
								query={query}
								skeletonClassName="h-28 rounded-lg"
							/>
						</>
					)}
				</div>
			)}
		</RememberedList>
	);
}
