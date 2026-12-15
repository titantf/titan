import type { MapDetail } from "@hype/contracts/maps";

import { formatHours } from "../shared/format";
import { Panel, PanelEmpty } from "./panel";
import { classRows } from "./view-model";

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

/** The nine classes: how much of the time on this map each one gets, and its K/D. */
export function MapClasses({ byClass }: { byClass: MapDetail["byClass"] }) {
	const rows = classRows(byClass);
	const played = rows.some((r) => r.secondsPlayed > 0);
	return (
		<Panel aside="All time" id="map-classes" title="Classes">
			{played ? (
				<table className="w-full text-sm">
					<caption className="sr-only">
						Share of play time and kills per death for each class
					</caption>
					<thead className="text-muted-foreground text-xs">
						<tr>
							<th className="pb-2 text-left font-normal" scope="col">
								Class
							</th>
							<th className="pb-2 text-left font-normal" scope="col">
								Share of time
							</th>
							<th className="pb-2 text-right font-normal" scope="col">
								K/D
							</th>
						</tr>
					</thead>
					<tbody>
						{rows.map((row) => (
							<tr key={row.class}>
								<th className="py-1.5 pr-3 text-left font-medium" scope="row">
									<span className="flex items-center gap-2">
										<svg
											aria-hidden="true"
											className="size-7 shrink-0 rounded-md bg-muted text-foreground/80"
											focusable="false"
										>
											<use href={`/avatars/class/${row.class}.svg#s`} />
										</svg>
										{CLASS_NAME[row.class] ?? row.class}
									</span>
								</th>
								<td className="w-full py-1.5 pr-3">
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
								<td className="py-1.5 text-right tabular-nums">
									{row.kills + row.deaths > 0 ? row.kd : "None"}
								</td>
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
