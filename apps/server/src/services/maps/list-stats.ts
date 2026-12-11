// Last-30-days play numbers of the map list, from what every server records
// for every map: the 5-minute player samples (server_stats: player-seconds
// and the peak, bots excluded) and the joins (server_connects: unique
// players). Keyed by lower-case BSP name (`mapKey`).
import type { MapSummary } from "@hype/contracts/maps";
import { ServerConnectModel, ServerStatModel } from "@hype/db";

import { SERVER_STAT_SLOT_MS } from "../stats/server-stat";
import { dayAt, lastDays, mapKey, RECENT_DAYS } from "./keys";

export type Last30 = MapSummary["last30"];

/** A map nobody played in the window. */
export const NO_PLAY: Last30 = {
	peakPlayers: 0,
	secondsPlayed: 0,
	uniquePlayers: 0,
};

const SLOT_SECONDS = SERVER_STAT_SLOT_MS / 1000;

/** UTC midnight starting the window (`RECENT_DAYS` days, today included). */
export function last30Since(now: Date | number): Date {
	const [first] = lastDays(RECENT_DAYS, now);
	return dayAt(first ?? "");
}

/** The names as stored and lower-cased: servers report the BSP file name. */
export const mapSpellings = (names: readonly string[]): string[] => [
	...new Set(names.flatMap((name) => [name, mapKey(name)])),
];

/**
 * Player-seconds, peak and unique players of each named map since the
 * window start. Maps without samples or joins are absent from the result.
 */
export async function last30ByMap(
	names: readonly string[],
	now: Date
): Promise<Map<string, Last30>> {
	const out = new Map<string, Last30>();
	if (names.length === 0) {
		return out;
	}
	const since = last30Since(now);
	const map = { $in: mapSpellings(names) };
	const [samples, joins] = await Promise.all([
		ServerStatModel.aggregate<{ _id: string; peak: number; seconds: number }>([
			{ $match: { date: { $gte: since }, map } },
			{
				$project: {
					humans: { $max: [0, { $subtract: ["$players", "$bots"] }] },
					key: { $toLower: "$map" },
				},
			},
			{
				$group: {
					_id: "$key",
					peak: { $max: "$humans" },
					seconds: { $sum: { $multiply: ["$humans", SLOT_SECONDS] } },
				},
			},
		]),
		ServerConnectModel.aggregate<{ _id: string; players: number }>([
			{ $match: { createdAt: { $gte: since }, map } },
			{ $group: { _id: { key: { $toLower: "$map" }, steamId: "$steamId" } } },
			{ $group: { _id: "$_id.key", players: { $sum: 1 } } },
		]),
	]);
	const entry = (key: string): Last30 => {
		const known = out.get(key) ?? { ...NO_PLAY };
		out.set(key, known);
		return known;
	};
	for (const row of samples) {
		const totals = entry(row._id);
		totals.peakPlayers = row.peak;
		totals.secondsPlayed = row.seconds;
	}
	for (const row of joins) {
		entry(row._id).uniquePlayers = row.players;
	}
	return out;
}
