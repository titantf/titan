import type { DeathrunRecordList } from "@hype/contracts/deathrun";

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
	type DeathrunView,
	GROUP_OPTIONS,
	RUNS_OPTIONS,
	SORT_OPTIONS,
	usualSort,
} from "./deathrun-records";
import { withPicked } from "./with-picked";

/** What the filters set in the address; the search box has `q`. */
const DEATHRUN_FILTERS = ["map", "runs", "group", "server"] as const;

/** Search, filters and order of the Deathrun records, kept in the address. */
export function DeathrunFilters({
	maps,
	servers,
	view,
}: Pick<DeathrunRecordList, "maps" | "servers"> & { view: DeathrunView }) {
	const usual = usualSort(view);
	return (
		<ListToolbar
			search={<ListSearch label="Search runs" placeholder="Player or map" />}
		>
			<ListFilters params={DEATHRUN_FILTERS} showLabel="Show runs">
				<ListFilter
					allLabel="All maps"
					label="Map"
					options={withPicked(mapOptions(maps), view.map, prettyMap(view.map))}
					param="map"
					value={view.map}
				/>
				<ListFilter
					allLabel="Any run"
					label="Runs"
					options={RUNS_OPTIONS}
					param="runs"
					value={view.runs}
				/>
				<ListFilter
					allLabel="Any weapons"
					label="Weapons"
					options={GROUP_OPTIONS}
					param="group"
					value={view.group}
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
			</ListFilters>
			<ListSort
				defaultValue={usual}
				options={SORT_OPTIONS}
				value={view.sort || usual}
			/>
			<ClearListFilters params={DEATHRUN_FILTERS} />
		</ListToolbar>
	);
}
