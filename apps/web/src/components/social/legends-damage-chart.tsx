"use client";

import type { LegendTimeline } from "@hype/contracts/legends-stats";

import { LineChart } from "@/components/servers/sparkline-chart";
import { useShownZone } from "@/hooks/use-viewer-zone";

/** A daily point is a whole UTC day: the same day for everybody. */
const UTC_DAY = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "short",
	timeZone: "UTC",
});

/**
 * A player's legend damage over time. Daily points show their UTC day
 * ("4 Mar"); hours and minutes are on the viewer's clock ("4 Mar, 15:00"),
 * and until the page runs in the browser they are UTC and say so.
 */
export function LegendsDamageChart({ timeline }: { timeline: LegendTimeline }) {
	const zone = useShownZone();
	const clock = new Intl.DateTimeFormat("en-GB", {
		day: "numeric",
		hour: "2-digit",
		minute: "2-digit",
		month: "short",
		timeZone: zone,
	});
	const tail = zone === "UTC" ? " UTC" : "";
	const labelOf = (at: string) =>
		timeline.unit === "day"
			? UTC_DAY.format(new Date(at))
			: `${clock.format(new Date(at))}${tail}`;
	return (
		<LineChart
			height={140}
			points={timeline.points.map((p) => ({
				label: labelOf(p.at),
				value: p.damage,
			}))}
			unit="damage"
		/>
	);
}
