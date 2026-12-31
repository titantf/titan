// Play numbers of one map for its page (GET /api/maps/:name), all measured:
// - map_days: rounds, round lengths, wins, kills, deaths, captures and class
//   time from the game plugin's events (key: lower-case BSP name), and the
//   play time the first servers recorded until 2025 (./play-totals.ts);
// - server_stats: the servers' 5-minute player samples (player-seconds, the
//   peak, the hour of day; bots excluded), with the hourly rollups of the
//   samples older than RAW_SAMPLE_DAYS (../stats/samples.ts);
// - server_connects: joins, and who joined while the map ran;
// - map_player_stats, map_player_days: who played it, also without a join on
//   it (a player who stays when the server changes the map joins only once).
// The arithmetic is in ./detail-totals.ts.
import type { MapDetail, MapTotals } from "@hype/contracts/maps";
import {
	MapDayModel,
	MapPlayerDayModel,
	MapPlayerStatModel,
	type mongoose,
	ServerConnectModel,
	ServerStatModel,
} from "@hype/db";

import { aggregateSamples } from "../stats/samples";
import { SERVER_STAT_SLOT_MS } from "../stats/server-stat";
import {
	classStats,
	dailyPlay,
	hourMeans,
	type JoinTotals,
	type MapDayRow,
	mapTotals,
	NO_JOINS,
	oldSampleDays,
	type SampleDay,
	sumEvents,
	sumSamples,
} from "./detail-totals";
import { DAILY_DAYS, dayAt, dayKey, lastDays, mapKey } from "./keys";
import { last30Since, mapSpellings } from "./list-stats";

/** Everything on the map page that comes from play. */
export interface PlayNumbers {
	allTime: MapTotals;
	byClass: MapDetail["byClass"];
	byHour: number[];
	daily: MapDetail["daily"];
	last30Full: MapTotals;
}

/** The spellings of one map in the servers' logs. */
interface MapMatch {
	$in: string[];
}

const SLOT_SECONDS = SERVER_STAT_SLOT_MS / 1000;
const UTC_DAY = (field: string) => ({
	$dateToString: { date: field, format: "%Y-%m-%d" },
});

/** Samples per UTC day (all time) and humans per UTC hour since `since30`. */
async function readSamples(map: MapMatch, since30: Date) {
	const [byDay, byHour] = await Promise.all([
		// All time: raw samples plus the hourly rollups of older hours.
		aggregateSamples<{ _id: string; humans: number; peak: number }>({ map }, [
			{
				$group: {
					_id: UTC_DAY("$date"),
					humans: { $sum: "$humansPosSum" },
					peak: { $max: { $max: [0, "$humansMax"] } },
				},
			},
		]),
		// The last 30 days are always raw (kept RAW_SAMPLE_DAYS).
		ServerStatModel.aggregate<{ _id: number; humans: number }>([
			{ $match: { date: { $gte: since30 }, map } },
			{
				$group: {
					_id: { $hour: "$date" },
					humans: { $sum: { $max: [0, { $subtract: ["$players", "$bots"] }] } },
				},
			},
		]),
	]);
	const days: SampleDay[] = byDay.map((d) => ({
		day: d._id,
		peak: d.peak,
		seconds: d.humans * SLOT_SECONDS,
	}));
	const hours = new Map(byHour.map((h) => [h._id, h.humans]));
	return { days, hours };
}

/** Join and play rows grouped into one total of joins and distinct players. */
const JOIN_TOTALS: mongoose.PipelineStage.FacetPipelineStage[] = [
	{
		$group: {
			_id: "$steamId",
			joins: { $sum: { $cond: [{ $eq: ["$played", true] }, 0, 1] } },
		},
	},
	{ $group: { _id: null, players: { $sum: 1 }, sessions: { $sum: "$joins" } } },
];

/**
 * Joins and distinct players all time and since `since30`, and distinct players
 * per day since `since90`. A player counts who joined a server on the map or
 * played on it: a map change is no join, and the joins on a Workshop map are
 * stored under the server's long name of it.
 */
async function readPlayers(name: string, since30: Date, since90: Date) {
	const mapName = mapKey(name);
	const [facets] = await ServerConnectModel.aggregate<{
		allTime: JoinTotals[];
		daily: { _id: string; players: number }[];
		last30: JoinTotals[];
	}>([
		{ $match: { map: { $in: mapSpellings([name]) } } },
		// Only fields of the {map, createdAt, steamId} index: no row is opened.
		{ $project: { _id: 0, createdAt: 1, steamId: 1 } },
		// Who ever played the map: without a date, so for all time only.
		{
			$unionWith: {
				coll: MapPlayerStatModel.collection.collectionName,
				pipeline: [
					{ $match: { mapName } },
					{ $project: { _id: 0, played: { $literal: true }, steamId: 1 } },
				],
			},
		},
		// Who played it on which day, from the {mapName, day, steamId} index.
		{
			$unionWith: {
				coll: MapPlayerDayModel.collection.collectionName,
				pipeline: [
					{ $match: { day: { $gte: dayKey(since90) }, mapName } },
					{
						$project: {
							_id: 0,
							createdAt: { $toDate: "$day" },
							played: { $literal: true },
							steamId: 1,
						},
					},
				],
			},
		},
		{
			$facet: {
				allTime: JOIN_TOTALS,
				daily: [
					{ $match: { createdAt: { $gte: since90 } } },
					{
						$group: {
							_id: { day: UTC_DAY("$createdAt"), steamId: "$steamId" },
						},
					},
					{ $group: { _id: "$_id.day", players: { $sum: 1 } } },
				],
				last30: [{ $match: { createdAt: { $gte: since30 } } }, ...JOIN_TOTALS],
			},
		},
	]);
	const totals = (rows: JoinTotals[] | undefined): JoinTotals => ({
		players: rows?.[0]?.players ?? NO_JOINS.players,
		sessions: rows?.[0]?.sessions ?? NO_JOINS.sessions,
	});
	return {
		allTime: totals(facets?.allTime),
		daily: new Map((facets?.daily ?? []).map((d) => [d._id, d.players])),
		last30: totals(facets?.last30),
	};
}

/** The play numbers of the map with BSP name `name` (any case). */
export async function loadPlayNumbers(
	name: string,
	now: Date
): Promise<PlayNumbers> {
	const since30 = last30Since(now);
	const dayKeys = lastDays(DAILY_DAYS, now);
	const since90 = dayAt(dayKeys[0] ?? dayKey(now));
	const map = { $in: mapSpellings([name]) };
	const [events, samples, joins] = await Promise.all([
		MapDayModel.find(
			{ mapName: mapKey(name) },
			{
				_id: 0,
				captures: 1,
				classes: 1,
				day: 1,
				deaths: 1,
				kills: 1,
				peakPlayers: 1,
				roundSeconds: 1,
				rounds: 1,
				sampleSeconds: 1,
				untimedRounds: 1,
				wins: 1,
			}
		).lean<MapDayRow[]>(),
		readSamples(map, since30),
		readPlayers(name, since30, since90),
	]);
	const from30 = dayKey(since30);
	const days = [...oldSampleDays(events), ...samples.days];
	return {
		allTime: mapTotals(sumEvents(events), sumSamples(days), joins.allTime),
		byClass: classStats(events),
		byHour: hourMeans(samples.hours, since30, now),
		daily: dailyPlay(dayKeys, samples.days, joins.daily),
		last30Full: mapTotals(
			sumEvents(events, from30),
			sumSamples(samples.days, from30),
			joins.last30
		),
	};
}
