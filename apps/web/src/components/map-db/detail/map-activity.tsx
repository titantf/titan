"use client";

import type { MapDetail } from "@hype/contracts/maps";
import { Num } from "@/components/core/num";
import { BarChart } from "@/components/stats/charts";
import { useShownZone } from "@/hooks/use-viewer-zone";
import { zonePlace } from "@/lib/zone";

import { Panel, PanelEmpty } from "./panel";
import { busiestHour, dailySeries, hourSeries } from "./view-model";

const fmt1 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

/** When people play: mean players by hour of day, and the last 90 days. */
export function MapActivity({
	byHour,
	daily,
}: Pick<MapDetail, "byHour" | "daily">) {
	const zone = useShownZone();
	const busiest = busiestHour(byHour, zone);
	const days = dailySeries(daily);
	const withHours = daily.some((d) => d.secondsPlayed > 0);
	const peak = daily.reduce((max, d) => Math.max(max, d.peakPlayers), 0);
	return (
		<Panel aside="Up to 90 days" id="map-activity" title="When people play">
			<div className="grid gap-6 lg:grid-cols-2">
				<div className="min-w-0 space-y-2">
					<div className="flex flex-wrap items-baseline justify-between gap-x-3">
						<h3 className="font-medium text-sm">By hour of day</h3>
						<p className="text-muted-foreground text-xs">
							{busiest
								? `Busiest at ${busiest.hour}, ${fmt1.format(busiest.players)} players on average`
								: "Mean players, last 30 days"}
						</p>
					</div>
					{busiest ? (
						<BarChart
							data={hourSeries(byHour, zone)}
							height={120}
							series={[
								{ decimals: true, key: "players", label: "Mean players" },
							]}
							title={`Mean players by hour of day (${zonePlace(zone)}), last 30 days`}
						/>
					) : (
						<PanelEmpty>No play recorded by hour yet.</PanelEmpty>
					)}
				</div>
				<div className="min-w-0 space-y-2">
					<div className="flex flex-wrap items-baseline justify-between gap-x-3">
						<h3 className="font-medium text-sm">Day by day</h3>
						{peak > 0 ? (
							<p className="text-muted-foreground text-xs">
								Peak <Num value={peak} /> players at once
							</p>
						) : null}
					</div>
					{days.length > 0 ? (
						<BarChart
							data={days}
							height={120}
							series={
								withHours
									? [
											{ decimals: true, key: "hours", label: "Hours played" },
											{ key: "peak", label: "Peak players", muted: true },
										]
									: [{ key: "peak", label: "Peak players" }]
							}
							title="Play per day, up to the last 90 days"
						/>
					) : (
						<PanelEmpty>No days recorded yet.</PanelEmpty>
					)}
				</div>
			</div>
		</Panel>
	);
}
