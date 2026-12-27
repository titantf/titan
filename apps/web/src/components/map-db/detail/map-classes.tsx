import type { MapDetail } from "@hype/contracts/maps";
import { cn } from "@hype/ui/lib/utils";

import { ClassIcon } from "@/components/core/class-icon";

import { formatHours } from "../shared/format";
import { Panel, PanelEmpty } from "./panel";
import { classRows, killsRecorded } from "./view-model";

const CLASS_NAME: Record<string, string> = {
	demoman: "Demoman",
	engineer: "Engineer",
	heavy: "Heavy",
	medic: "Medic",
	pyro: "Pyro",
	scout: "Scout",
	sniper: "Sniper",
	soldier: "Soldier",
	spy: "Spy",
};

/**
 * The nine classes: how much of the time on this map each one gets, and its
 * K/D on a map with recorded kills.
 */
export function MapClasses({ byClass }: { byClass: MapDetail["byClass"] }) {
	const rows = classRows(byClass);
	const played = rows.some((r) => r.secondsPlayed > 0);
	const kills = killsRecorded(rows);
	return (
		<Panel aside="All time" id="map-classes" title="Classes">
			{played ? (
				<table className="w-full text-sm">
					<caption className="sr-only">
						{kills
							? "Share of play time and kills per death for each class"
							: "Share of play time for each class"}
					</caption>
					<thead className="text-muted-foreground text-xs">
						<tr>
							<th className="pb-2 text-left font-normal" scope="col">
								Class
							</th>
							<th className="pb-2 text-left font-normal" scope="col">
								Share of time
							</th>
							{kills ? (
								<th className="pb-2 text-right font-normal" scope="col">
									K/D
								</th>
							) : null}
						</tr>
					</thead>
					<tbody>
						{rows.map((row) => (
							<tr key={row.class}>
								<th className="py-1.5 pr-3 text-left font-medium" scope="row">
									<span className="flex items-center gap-2">
										<ClassIcon className="size-6" tfClass={row.class} />
										{CLASS_NAME[row.class] ?? row.class}
									</span>
								</th>
								<td className={cn("w-full py-1.5", kills && "pr-3")}>
									<span className="flex items-center gap-2">
										<span className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
											<span
												className="block h-full rounded-full bg-brand"
												style={{ width: `${row.share}%` }}
											/>
										</span>
										<span
											className="w-10 shrink-0 text-right tabular-nums"
											title={formatHours(row.secondsPlayed, { long: true })}
										>
											{row.share}%
										</span>
									</span>
								</td>
								{kills ? (
									<td className="py-1.5 text-right tabular-nums">
										{row.kills + row.deaths > 0 ? row.kd : "None"}
									</td>
								) : null}
							</tr>
						))}
					</tbody>
				</table>
			) : (
				<PanelEmpty>No class time recorded on this map yet.</PanelEmpty>
			)}
		</Panel>
	);
}
