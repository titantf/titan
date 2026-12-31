"use client";

import type { StaffStorms, StormHour } from "@hype/contracts/overcharge-storm";
import { cn } from "@hype/ui/lib/utils";

import { SettingsCard } from "@/components/core/setting-controls";
import { useShownZone } from "@/hooks/use-viewer-zone";
import { zoneName, zoneOffset } from "@/lib/zone";

import { type ClockHour, clockHours } from "./storm-draft";

const PLAYERS = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

/** "1 player", "1.4 players": the word goes with the number that is shown. */
const playersText = (players: number): string => {
	const shown = PLAYERS.format(players);
	return `${shown} ${shown === "1" ? "player" : "players"}`;
};

const hourWords = ({ players, quiet, starts }: ClockHour): string =>
	`${starts}: ${playersText(players)}${quiet ? ", quiet" : ""}`;

function HourBars({
	hours,
	name,
	offset,
}: {
	hours: readonly StormHour[];
	name: string;
	offset: number;
}) {
	const rows = clockHours(hours, offset);
	const most = Math.max(1, ...rows.map((row) => row.players));
	return (
		<section aria-label={name} className="min-w-0 space-y-2">
			<h3 className="font-medium text-sm">{name}</h3>
			<ol className="flex h-36 items-stretch gap-0.5">
				{rows.map((row, at) => (
					<li
						className="flex min-w-0 flex-1 flex-col justify-end"
						key={row.hour}
						title={hourWords(row)}
					>
						<span className="sr-only">{hourWords(row)}</span>
						<span aria-hidden="true" className="flex min-h-0 flex-1 items-end">
							<span
								className={cn(
									"block min-h-0.5 w-full rounded-t-sm",
									row.quiet ? "bg-brand" : "bg-foreground/25"
								)}
								style={{ height: `${(row.players / most) * 100}%` }}
							/>
						</span>
						<span
							aria-hidden="true"
							className="mt-1 h-4 whitespace-nowrap text-[10px] text-muted-foreground tabular-nums"
						>
							{at % 6 === 0 ? row.starts : ""}
						</span>
					</li>
				))}
			</ol>
			<p className="text-muted-foreground text-xs">
				Busiest hour: {playersText(Math.max(...rows.map((row) => row.players)))}
			</p>
		</section>
	);
}

/** When people are on, and the quiet hours most Storms go to. */
export function StormHoursCard({
	hours,
	now,
}: Pick<StaffStorms, "hours" | "now">) {
	const zone = useShownZone();
	const at = Date.parse(now);
	const offset = zoneOffset(at, zone);
	return (
		<SettingsCard
			description={`Players on all servers together, the average of the last 28 days, on your clock: ${zoneName(zone, at)}. Weekdays and weekends are UTC days.`}
			id="storms-hours"
			title="Players per hour"
		>
			<div className="space-y-4 pt-2">
				<p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
					<span className="inline-flex items-center gap-2">
						<span aria-hidden="true" className="size-3 rounded-sm bg-brand" />
						Quiet: most Storms start here
					</span>
					<span className="inline-flex items-center gap-2">
						<span
							aria-hidden="true"
							className="size-3 rounded-sm bg-foreground/25"
						/>
						Busy
					</span>
				</p>
				<div className="grid gap-6 lg:grid-cols-2">
					<HourBars hours={hours.weekday} name="Weekdays" offset={offset} />
					<HourBars hours={hours.weekend} name="Weekends" offset={offset} />
				</div>
			</div>
		</SettingsCard>
	);
}
