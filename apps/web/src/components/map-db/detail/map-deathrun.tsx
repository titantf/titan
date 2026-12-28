import type {
	DeathrunRecord,
	DeathrunRecordList,
} from "@hype/contracts/deathrun";
import Link from "next/link";

import { DeathrunList } from "@/components/stats/deathrun-list";
import { deathrunHref } from "@/components/stats/deathrun-records";

import { Panel, PanelEmpty } from "./panel";

/** The page of the records has the rest. */
const ROWS = 5;

/** The fastest runners of a Deathrun map and the viewer's own best (#4164). */
export function MapDeathrun({
	data,
	map,
	me = null,
	own = [],
}: {
	/** Null when the records did not answer. */
	data: DeathrunRecordList | null;
	map: string;
	me?: string | null;
	/** The viewer's own times on the map, the fastest first. */
	own?: readonly DeathrunRecord[];
}) {
	if (!data) {
		return null;
	}
	const top = data.items.slice(0, ROWS);
	const [mine] = own;
	const listed = top.some(({ steamId }) => steamId === me);
	return (
		<Panel
			aside={
				data.total > 0 ? (
					<Link
						className="rounded-sm underline underline-offset-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
						href={deathrunHref({ map: map.toLowerCase() })}
						prefetch={false}
					>
						All times
					</Link>
				) : null
			}
			id="map-deathrun"
			title="Deathrun records"
		>
			{top.length > 0 ? (
				<DeathrunList inCard me={me} records={top} showMap={false} />
			) : (
				<PanelEmpty>Nobody has finished this map yet.</PanelEmpty>
			)}
			{mine && !listed ? (
				<div className="mt-4">
					<h3 className="mb-2 font-semibold text-sm">Your best time</h3>
					<DeathrunList inCard me={me} records={[mine]} showMap={false} />
				</div>
			) : null}
		</Panel>
	);
}
