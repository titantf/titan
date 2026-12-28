import type { MissionRunList } from "@hype/contracts/mission-runs";

import { mapOptions, prettyMap } from "@/components/servers/rotation-model";
import {
	ClearListFilters,
	ListFilter,
	ListSort,
	ListToolbar,
} from "@/components/site/list-controls";
import { ListFilters } from "@/components/site/list-filters";
import { ListSearch } from "@/components/site/list-search";

import {
	CLASS_OPTIONS,
	type MissionRunsView,
	MODE_OPTIONS,
	missionRunsHref,
	runSortOptions,
	TIER_OPTIONS,
} from "./mission-runs";
import { LinkSwitch } from "./mission-select";
import { teamLabel } from "./mission-times";
import { withPicked } from "./with-picked";

/** What the filters set in the address; the search box has `q`. */
const RUN_FILTERS = [
	"map",
	"mission",
	"tier",
	"mode",
	"team",
	"server",
	"class",
] as const;

/** Search, filters and order of the finished runs, all kept in the address. */
export function MissionRunFilters({
	maps,
	missions,
	servers,
	teams,
	view,
}: Pick<MissionRunList, "maps" | "missions" | "servers" | "teams"> & {
	view: MissionRunsView;
}) {
	// Only the runs of one mission have a fastest: without it the order goes.
	const needsMission = view.sort === "fastest" ? ["sort"] : [];
	return (
		<ListToolbar
			search={
				<ListSearch label="Search runs" placeholder="Player, mission or map" />
			}
		>
			<ListFilters
				needed={needsMission}
				params={RUN_FILTERS}
				showLabel="Show runs"
			>
				<ListFilter
					allLabel="All maps"
					clears={["mission", ...needsMission]}
					label="Map"
					options={withPicked(mapOptions(maps), view.map, prettyMap(view.map))}
					param="map"
					value={view.map}
				/>
				{missions.length > 0 || view.mission ? (
					<ListFilter
						allLabel="All missions"
						label="Mission"
						needed={needsMission}
						options={withPicked(
							missions.map(({ id, name }) => ({ label: name, value: id })),
							view.mission,
							view.mission
						)}
						param="mission"
						value={view.mission}
					/>
				) : null}
				<ListFilter
					allLabel="Any difficulty"
					label="Difficulty"
					options={TIER_OPTIONS}
					param="tier"
					value={view.tier}
				/>
				<ListFilter
					allLabel="Any mode"
					label="Mode"
					options={MODE_OPTIONS}
					param="mode"
					value={view.mode}
				/>
				<ListFilter
					allLabel="Any team size"
					label="Team"
					options={withPicked(
						teams.map((size) => ({
							label: teamLabel(size),
							value: String(size),
						})),
						view.team,
						teamLabel(Number(view.team))
					)}
					param="team"
					value={view.team}
				/>
				{servers.length > 0 || view.server ? (
					<ListFilter
						allLabel="All servers"
						label="Server"
						options={withPicked(
							servers.map(({ id, name }) => ({ label: name, value: id })),
							view.server,
							"A server without runs"
						)}
						param="server"
						value={view.server}
					/>
				) : null}
				<ListFilter
					allLabel="Any class"
					label="Class"
					options={CLASS_OPTIONS}
					param="class"
					value={view.class}
				/>
			</ListFilters>
			<ListSort
				defaultValue="newest"
				options={runSortOptions(view.mission)}
				value={view.sort}
			/>
			<LinkSwitch
				checked={view.invalid}
				href={missionRunsHref({ ...view, invalid: !view.invalid, page: 1 })}
				label="Show invalid runs"
			/>
			<ClearListFilters params={[...RUN_FILTERS, "invalid"]} />
		</ListToolbar>
	);
}
