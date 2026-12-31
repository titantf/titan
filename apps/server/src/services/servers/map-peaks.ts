// A map's best player count per day over the last 30 days, for the server page
// and the map's share picture. Every visitor of a server page asks for it, and
// one read goes through a month of 5-minute samples, so it is kept as long as
// the server charts (./stats.ts).
import { ServerStatModel } from "@hype/db";

import { BRIEF_STALE_MS, cached } from "../stats/cache";
import { SERVER_STATS_TTL_MS } from "./stats";

const HISTORY_MS = 30 * 86_400_000;

export interface MapDayPeak {
	day: string;
	peak: number;
}

async function readMapPeaks(map: string): Promise<MapDayPeak[]> {
	const rows = await ServerStatModel.aggregate<{ _id: string; peak: number }>([
		{ $match: { date: { $gte: new Date(Date.now() - HISTORY_MS) }, map } },
		{
			$group: {
				_id: { $dateToString: { date: "$date", format: "%Y-%m-%d" } },
				peak: { $max: { $subtract: ["$players", "$bots"] } },
			},
		},
		{ $sort: { _id: 1 } },
	]);
	return rows.map((row) => ({ day: row._id, peak: Math.max(0, row.peak) }));
}

export const mapPeaks = (map: string): Promise<MapDayPeak[]> =>
	cached(
		`servers:map-peaks:${map}`,
		SERVER_STATS_TTL_MS,
		() => readMapPeaks(map),
		BRIEF_STALE_MS
	);
