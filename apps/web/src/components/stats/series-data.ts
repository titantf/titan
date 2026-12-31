// Pure helpers of the statistics dashboard: range order and "is there
// anything recorded yet" checks for the series and session sections.
import type {
	RangeSeries,
	SeriesPoint,
	StatisticsData,
} from "@hype/contracts/stats";

export const RANGE_LABELS: Record<string, string> = {
	"1M": "Last month",
	"1w": "Last week",
	"1y": "Last year",
	"24h": "Last 24 hours",
	"3M": "Last 3 months",
	"6M": "Last 6 months",
	all: "All time",
};

/** The order of the range buttons, short to long. */
const RANGE_ORDER = ["24h", "1w", "1M", "3M", "6M", "1y", "all"];

/** The ranges present in `ranges` that the dashboard knows how to label. */
export function rangeNames(ranges: RangeSeries): string[] {
	return RANGE_ORDER.filter((r) => r in ranges);
}

/** The range that is open at first: the last month, or the shortest one. */
export function defaultRange(names: readonly string[]): string {
	return names.includes("1M") ? "1M" : (names[0] ?? "24h");
}

/** True when at least one bucket of one labelled range holds a point. */
export function hasPoints(ranges: RangeSeries): boolean {
	return rangeNames(ranges).some((range) =>
		Object.values(ranges[range] ?? {}).some((points) => points.length > 0)
	);
}

/** True when any server session table has a row. */
export function hasServerSessions(servers: StatisticsData["servers"]): boolean {
	return (
		servers.table.length > 0 ||
		servers.all.length > 0 ||
		servers.month.length > 0
	);
}

/** True when the network player count was saved at least once. */
export function hasPlayerCounts(players: StatisticsData["players"]): boolean {
	return (
		players.daily.length > 0 ||
		players.last24h.length > 0 ||
		hasPoints(players.windows)
	);
}

/**
 * Every value key used by the points, in first-seen order. Bots come last: the
 * first key gets the solid bars, and players are solid in every chart.
 */
export function seriesKeys(points: SeriesPoint[]): string[] {
	const keys = new Set<string>();
	for (const p of points) {
		for (const k of Object.keys(p.values)) {
			keys.add(k);
		}
	}
	return [...keys].toSorted(
		(a, b) => Number(a === "bots") - Number(b === "bots")
	);
}
