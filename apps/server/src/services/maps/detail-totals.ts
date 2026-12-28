// Pure arithmetic of the map page's numbers (GET /api/maps/:name): sums of
// the game plugin's per-day rows, of the servers' player samples and of the
// join log, turned into the contract's totals, class rows, hour means and
// days. The reads live in ./detail-play.ts.
import {
	type MapDetail,
	type MapTotals,
	TF2_CLASSES,
} from "@hype/contracts/maps";

import { SERVER_STAT_SLOT_MS } from "../stats/server-stat";
import { DAY_MS, dayStart } from "./keys";

/** The fields of one map_days row the page reads (game plugin events). */
export interface MapDayRow {
	captures?: number | null;
	/** Per class name: seconds played, kills and deaths. */
	classes?: Record<
		string,
		{ deaths?: number; kills?: number; seconds?: number } | null | undefined
	> | null;
	day: string;
	deaths?: number | null;
	kills?: number | null;
	/** Most humans at once. */
	peakPlayers?: number | null;
	roundSeconds?: number | null;
	rounds?: number | null;
	/** Player-seconds the first servers recorded (./play-totals.ts). */
	sampleSeconds?: number | null;
	/** Rounds that ended without a known length. */
	untimedRounds?: number | null;
	wins?: { blu?: number; red?: number; stalemate?: number } | null;
}

/** Rounds, fights and captures of a run of days. */
export interface EventSums {
	captures: number;
	deaths: number;
	kills: number;
	roundSeconds: number;
	rounds: number;
	/** Rounds without a known length, left out of the mean. */
	untimedRounds: number;
	wins: MapTotals["wins"];
}

/** Player samples of one UTC day: player-seconds and the peak, bots excluded. */
export interface SampleDay {
	day: string;
	peak: number;
	seconds: number;
}

/** Joins in a window: join rows and distinct players. */
export interface JoinTotals {
	players: number;
	sessions: number;
}

export const NO_JOINS: JoinTotals = { players: 0, sessions: 0 };

const SLOTS_PER_HOUR = 3_600_000 / SERVER_STAT_SLOT_MS;
const n = (value: number | null | undefined) => value ?? 0;

/** Sums of the rows from day `fromDay` on (every row by default). */
export function sumEvents(rows: readonly MapDayRow[], fromDay = ""): EventSums {
	const out: EventSums = {
		captures: 0,
		deaths: 0,
		kills: 0,
		roundSeconds: 0,
		rounds: 0,
		untimedRounds: 0,
		wins: { blu: 0, red: 0, stalemate: 0 },
	};
	for (const row of rows) {
		if (row.day >= fromDay) {
			out.captures += n(row.captures);
			out.deaths += n(row.deaths);
			out.kills += n(row.kills);
			out.roundSeconds += n(row.roundSeconds);
			out.rounds += n(row.rounds);
			out.untimedRounds += n(row.untimedRounds);
			out.wins.blu += n(row.wins?.blu);
			out.wins.red += n(row.wins?.red);
			out.wins.stalemate += n(row.wins?.stalemate);
		}
	}
	return out;
}

/** The days the first servers recorded, as player samples. */
export const oldSampleDays = (rows: readonly MapDayRow[]): SampleDay[] =>
	rows.flatMap((row) =>
		n(row.sampleSeconds) > 0
			? [
					{
						day: row.day,
						peak: n(row.peakPlayers),
						seconds: n(row.sampleSeconds),
					},
				]
			: []
	);

/** Player-seconds and the highest sample from day `fromDay` on. */
export function sumSamples(
	days: readonly SampleDay[],
	fromDay = ""
): { peak: number; seconds: number } {
	let peak = 0;
	let seconds = 0;
	for (const d of days) {
		if (d.day >= fromDay) {
			peak = Math.max(peak, d.peak);
			seconds += d.seconds;
		}
	}
	return { peak, seconds };
}

/** One window's totals from its three sources. */
export function mapTotals(
	events: EventSums,
	samples: { peak: number; seconds: number },
	joins: JoinTotals
): MapTotals {
	const timedRounds = events.rounds - events.untimedRounds;
	return {
		captures: events.captures,
		deaths: events.deaths,
		kills: events.kills,
		peakPlayers: samples.peak,
		roundSecondsAvg:
			timedRounds > 0
				? Math.round((events.roundSeconds / timedRounds) * 10) / 10
				: 0,
		rounds: events.rounds,
		secondsPlayed: samples.seconds,
		sessions: joins.sessions,
		uniquePlayers: joins.players,
		wins: events.wins,
	};
}

/** Class time and fights of every row, TF2's order, classes never seen left out. */
export function classStats(rows: readonly MapDayRow[]): MapDetail["byClass"] {
	return TF2_CLASSES.flatMap((name) => {
		let deaths = 0;
		let kills = 0;
		let secondsPlayed = 0;
		for (const row of rows) {
			const c = row.classes?.[name];
			deaths += n(c?.deaths);
			kills += n(c?.kills);
			secondsPlayed += n(c?.seconds);
		}
		return deaths + kills + secondsPlayed > 0
			? [{ class: name, deaths, kills, secondsPlayed }]
			: [];
	});
}

/** 5-minute slots of UTC hour `hour` from `since` (a UTC midnight) up to `now`. */
export function hourSlots(hour: number, since: Date, now: Date): number {
	const today = dayStart(now).getTime();
	const fullDays = Math.max(0, Math.round((today - since.getTime()) / DAY_MS));
	const hourNow = now.getUTCHours();
	let todaySlots = 0;
	if (hour < hourNow) {
		todaySlots = SLOTS_PER_HOUR;
	} else if (hour === hourNow) {
		const intoHour = now.getTime() - today - hour * 3_600_000;
		todaySlots = Math.floor(intoHour / SERVER_STAT_SLOT_MS) + 1;
	}
	return fullDays * SLOTS_PER_HOUR + todaySlots;
}

/**
 * Mean humans on the map per UTC hour of day: the humans of every sample of
 * that hour (all servers together) over the slots the window has had.
 */
export function hourMeans(
	humansByHour: ReadonlyMap<number, number>,
	since: Date,
	now: Date
): number[] {
	return Array.from({ length: 24 }, (_, hour) => {
		const slots = hourSlots(hour, since, now);
		const humans = humansByHour.get(hour) ?? 0;
		return slots > 0 ? Math.round((humans / slots) * 100) / 100 : 0;
	});
}

/** One row per day key, oldest first; a day without samples or joins is 0. */
export function dailyPlay(
	dayKeys: readonly string[],
	samples: readonly SampleDay[],
	uniques: ReadonlyMap<string, number>
): MapDetail["daily"] {
	const byDay = new Map(samples.map((s) => [s.day, s]));
	return dayKeys.map((day) => ({
		day,
		peakPlayers: byDay.get(day)?.peak ?? 0,
		secondsPlayed: byDay.get(day)?.seconds ?? 0,
		uniquePlayers: uniques.get(day) ?? 0,
	}));
}
