// Turns a MapDetail into what the map page's panels draw. Pure and zod-free.
import type { MapDetail, MapShot } from "@hype/contracts/maps";
import type { ServerRotation } from "@hype/contracts/server-rotation";
import { rotationHas, sameMap } from "@hype/contracts/server-rotation-rules";
import type { SeriesPoint } from "@hype/contracts/stats";

import { isFull, plusNote } from "@/components/servers/server-status";
import type { ServerView } from "@/components/servers/types";
import { TF_CLASSES, type TfClass } from "@/lib/class-avatar";
import { formatDayUtc, percentShares } from "@/lib/format";
import { zoneLabel, zoneOffset } from "@/lib/zone";

import { kdRatio } from "./format";

/** Pictures for the hero, in the server's cover order; the top-down view has its own panel. */
export const heroShots = (shots: readonly MapShot[]): MapShot[] =>
	shots.filter((s) => s.kind !== "overview" && s.url);

/** Who gets in: everybody, only Titan+ and staff, or only with the password. */
function doorRank(server: ServerView): number {
	if (server.state?.locked) {
		return 2;
	}
	return plusNote(server) ? 1 : 0;
}

/**
 * The server a Join button sends the player to: live, not full (a player who
 * is joining has a seat too), one that everybody can join before one that
 * keeps its last seats or asks for a password, the most humans (a game in
 * progress beats an empty server), then the first of the list.
 */
export function pickJoinServer(
	servers: readonly ServerView[]
): ServerView | null {
	let best: ServerView | null = null;
	let bestHumans = -1;
	let bestRank = 0;
	for (const s of servers) {
		const st = s.state;
		if (!(st && s.connectUrl) || isFull(st)) {
			continue;
		}
		const rank = doorRank(s);
		if (
			!best ||
			rank < bestRank ||
			(rank === bestRank && st.players > bestHumans)
		) {
			best = s;
			bestHumans = st.players;
			bestRank = rank;
		}
	}
	return best;
}

/**
 * The map whose mission records its page links; null without missions. A map
 * of another mode can have some too: Overclock is played on cp_granary.
 */
export const missionsMapOf = ({
	hasMissions,
	mode,
	name,
}: Pick<MapDetail, "hasMissions" | "mode" | "name">): string | null =>
	mode === "mvm" || hasMissions ? name : null;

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

/**
 * Whether kills were recorded at all. The game servers send them only for
 * player against player, so on a map played as MvM every count is 0: leave
 * the kills out there, 0 is not what happened.
 */
export const killsRecorded = (
	rows: readonly { deaths?: number; kills: number }[]
): boolean => rows.some((r) => r.kills + (r.deaths ?? 0) > 0);

/** Slender Fortress: RED survives together, BLU is the boss and who it caught. */
export const isSurvival = (mode: string): boolean => mode === "slender";

/**
 * Who RED and BLU are in the rounds of a mode, RED first. The boss plays on
 * BLU in Slender Fortress and in Freak Fortress.
 */
export function roundSides(mode: string): readonly [string, string] {
	if (isSurvival(mode)) {
		return ["Survivors", "The boss"];
	}
	return mode === "vsh" ? ["Players", "The boss"] : ["RED", "BLU"];
}

const pad2 = (n: number) => String(n).padStart(2, "0");

const DAY_MINUTES = 1440;

/** Minutes after midnight in a zone `offset` minutes ahead when UTC hour `h` begins. */
const minuteOf = (h: number, offset: number) =>
	(((h * 60 + offset) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;

/** "08:00 SGT": the clock in `zone` when UTC hour `h` begins. */
function hourLabel(h: number, zone: string, now: number): string {
	const minute = minuteOf(h, zoneOffset(now, zone));
	return `${pad2(Math.floor(minute / 60))}:${pad2(minute % 60)} ${zoneLabel(now, zone)}`;
}

/**
 * Mean players by hour of the day in `zone`, from midnight on. `byHour` is
 * stored by UTC hour; the zone's offset today moves it (#1476). Two decimals,
 * as the server sends: a quiet map has under 0.1 players in every hour.
 */
export function hourSeries(
	byHour: readonly number[],
	zone = "UTC",
	now = Date.now()
): SeriesPoint[] {
	const offset = zoneOffset(now, zone);
	return Array.from({ length: 24 }, (_, h) => h)
		.sort((a, b) => minuteOf(a, offset) - minuteOf(b, offset))
		.map((h) => ({
			key: `h${h}`,
			label: hourLabel(h, zone, now),
			values: { players: Math.round((byHour[h] ?? 0) * 100) / 100 },
		}));
}

/** The busiest hour on the clock of `zone`, or null when nobody played. */
export function busiestHour(
	byHour: readonly number[],
	zone = "UTC",
	now = Date.now()
): { hour: string; players: number } | null {
	let best = -1;
	let players = 0;
	for (const [h, value] of byHour.entries()) {
		if (value > players) {
			players = value;
			best = h;
		}
	}
	return best < 0 ? null : { hour: hourLabel(best, zone, now), players };
}

/** Days as chart points: hours played and the peak player count. */
export function dailySeries(daily: MapDetail["daily"]): SeriesPoint[] {
	return daily.map((d) => ({
		key: d.day,
		label: formatDayUtc(d.day),
		values: {
			hours: Math.round((d.secondsPlayed / 3600) * 1000) / 1000,
			peak: d.peakPlayers,
		},
	}));
}

/** The live servers running the map `name` now (any case of the BSP name). */
export function serversOnMap(
	servers: readonly ServerView[],
	name: string
): ServerView[] {
	return servers.filter((s) => s.state && sameMap(s.state.map, name));
}

/**
 * `serversOnMap` of the server list's answer. Null, "not known": the list did
 * not answer, or its status check has stopped and it names no server here.
 */
export function knownOnMap(
	list: { servers: readonly ServerView[]; statusKnown?: boolean } | null,
	name: string
): ServerView[] | null {
	if (!list) {
		return null;
	}
	const servers = serversOnMap(list.servers, name);
	return servers.length === 0 && list.statusKnown === false ? null : servers;
}

/**
 * The servers with `name` in their rotation (titantf/titan#425), in the
 * server list's order.
 */
export function serversRotating(
	servers: readonly ServerView[],
	rotations: readonly ServerRotation[],
	name: string
): ServerView[] {
	const ids = new Set(
		rotations.filter((r) => rotationHas(r, name)).map((r) => r.serverId)
	);
	return servers.filter((s) => ids.has(s.serverId));
}

/**
 * The servers that play Mann vs. Machine on the map `name` (#1443). Its name
 * says so, or else the server must: other modes play maps like ctf_turbine too.
 */
export function mvmServers(
	servers: readonly ServerView[],
	name: string
): ServerView[] {
	return name.toLowerCase().startsWith("mvm_")
		? [...servers]
		: servers.filter((s) => s.tags.includes("mvm"));
}

/** Whether any round or play time was recorded on the map. */
export function hasPlayStats(detail: Pick<MapDetail, "allTime">): boolean {
	return detail.allTime.rounds > 0 || detail.allTime.secondsPlayed > 0;
}
