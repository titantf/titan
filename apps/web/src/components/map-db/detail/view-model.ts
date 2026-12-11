// Turns a MapDetail into what the map page's panels draw. Pure and zod-free.
import type { MapDetail, MapShot } from "@hype/contracts/maps";
import type { SeriesPoint } from "@hype/contracts/stats";

import type { ServerView } from "@/components/servers/types";
import type { TfClass } from "@/lib/class-avatar";
import { TF_CLASSES } from "@/lib/class-avatar";
import { percentShares } from "@/lib/format";

import { kdRatio } from "./format";

/** Pictures for the hero: the mapper's camera shots first, then uploads. */
export function heroShots(shots: readonly MapShot[]): MapShot[] {
	const rank = (s: MapShot) => (s.kind === "spectator" ? 0 : 1);
	return shots
		.filter((s) => s.kind !== "overview" && s.url)
		.map((s, i) => ({ i, s }))
		.sort((a, b) => rank(a.s) - rank(b.s) || a.i - b.i)
		.map(({ s }) => s);
}

/**
 * The server a Join button sends the player to: live, not full, the most
 * humans (a game in progress beats an empty server), then the lowest id.
 */
export function pickJoinServer(
	servers: readonly ServerView[]
): ServerView | null {
	let best: ServerView | null = null;
	let bestHumans = -1;
	for (const s of servers) {
		const st = s.state;
		if (!(st && s.connectUrl) || (st.slots > 0 && st.players >= st.slots)) {
			continue;
		}
		const humans = Math.max(0, st.players - st.bots);
		if (humans > bestHumans) {
			best = s;
			bestHumans = humans;
		}
	}
	return best;
}

export interface ClassRow {
	class: TfClass;
	deaths: number;
	kd: string;
	kills: number;
	secondsPlayed: number;
	/** Whole-number share of all class time; the nine add up to 100. */
	share: number;
}

/** All nine classes in TF2's order, missing ones as zero. */
export function classRows(byClass: MapDetail["byClass"]): ClassRow[] {
	const found = new Map(byClass.map((c) => [c.class, c]));
	const seconds = TF_CLASSES.map((c) => found.get(c)?.secondsPlayed ?? 0);
	const shares = percentShares(seconds);
	return TF_CLASSES.map((c, i) => {
		const row = found.get(c);
		const kills = row?.kills ?? 0;
		const deaths = row?.deaths ?? 0;
		return {
			class: c,
			deaths,
			kd: kdRatio(kills, deaths),
			kills,
			secondsPlayed: seconds[i] ?? 0,
			share: shares[i] ?? 0,
		};
	});
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/** Mean players by UTC hour as chart points ("00:00" to "23:00"). */
export function hourSeries(byHour: readonly number[]): SeriesPoint[] {
	return Array.from({ length: 24 }, (_, h) => ({
		key: `h${h}`,
		label: `${pad2(h)}:00 UTC`,
		values: { players: Math.round((byHour[h] ?? 0) * 10) / 10 },
	}));
}

/** The busiest UTC hour, or null when nobody played. */
export function busiestHour(
	byHour: readonly number[]
): { hour: string; players: number } | null {
	let best = -1;
	let players = 0;
	for (const [h, value] of byHour.entries()) {
		if (value > players) {
			players = value;
			best = h;
		}
	}
	return best < 0 ? null : { hour: `${pad2(best)}:00 UTC`, players };
}

/** Days as chart points: hours played and the peak player count. */
export function dailySeries(daily: MapDetail["daily"]): SeriesPoint[] {
	return daily.map((d) => ({
		key: d.day,
		label: d.day,
		values: {
			hours: Math.round((d.secondsPlayed / 3600) * 10) / 10,
			peak: d.peakPlayers,
		},
	}));
}

/** The live servers running the map `name` now (any case of the BSP name). */
export function serversOnMap(
	servers: readonly ServerView[],
	name: string
): ServerView[] {
	const key = name.toLowerCase();
	return servers.filter((s) => s.state?.map.toLowerCase() === key);
}

/** Whether any round or play time was recorded on the map. */
export function hasPlayStats(detail: Pick<MapDetail, "allTime">): boolean {
	return detail.allTime.rounds > 0 || detail.allTime.secondsPlayed > 0;
}
