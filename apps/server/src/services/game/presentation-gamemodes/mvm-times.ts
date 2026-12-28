// MvM wave and mission times (#1443): the best ranked time before this one, told
// to the game server in the event's result, and what each player did in a run.
// Times only compare within one mission, team size and x1000 setting, and runs
// with the extended upgrade list (#1640) only with each other.
import { NovusMissionCompletionModel, NovusWaveModel } from "@hype/db";
import { hadNoClass, isMvmAfk } from "@hype/game-contract";

import { missionSavedAs } from "../../servers/map-pools/renames";
import type { EventCtx } from "../core/registry";
import type { ObjectId } from "../core/types";

/**
 * The rows that count for their player: not the ones they were AFK in (#1985)
 * or had no class in (#3179).
 */
export const NOT_AFK = { afk: { $ne: true } } as const;

export interface TimeField {
	/** The longer upgrade list was on: a group of its own. Rows without it have no value. */
	extendedUpgrades?: boolean;
	map: string;
	popfile: string;
	teamSize: number;
	x1000: boolean;
}

/** What a query asks for to find a mission's rows, also under its old names. */
export const sameMission = ({
	map,
	popfile,
}: Pick<TimeField, "map" | "popfile">) => ({
	map,
	popfile: { $in: missionSavedAs({ map, popfile }) },
});

/** What a query asks for to find the rows a time of `field` compares with. */
export const sameGroup = (field: TimeField) => ({
	...field,
	...sameMission(field),
	extendedUpgrades: field.extendedUpgrades ? true : { $ne: true },
});

/** A saved time in seconds; without `exact` it is known to the second only. */
export interface SavedTime {
	exact?: boolean;
	time: number;
}

/** A saved time in milliseconds, or null when it was saved in whole seconds. */
export const exactMs = ({ exact, time }: SavedTime): number | null =>
	exact ? Math.round(time * 1000) : null;

/** The best time as the game server is told: whole seconds, and milliseconds. */
export const toldBest = (best: SavedTime | null) => ({
	best: best && Math.round(best.time),
	bestMs: best && exactMs(best),
});

const BEST_FIELDS = { _id: 0, exact: 1, time: 1 } as const;

export async function bestWave(
	ctx: EventCtx,
	field: TimeField,
	wave: number
): Promise<SavedTime | null> {
	return await NovusWaveModel.findOne(
		{ ...sameGroup(field), success: true, unranked: "", wave },
		BEST_FIELDS,
		{ session: ctx.session }
	)
		.sort({ time: 1 })
		.lean<SavedTime>();
}

/** The team an event names: the players it lists, or more when the plugin counted more. */
export const sentTeam = (p: { teamSize?: number }, players: number): number =>
	Math.max(players, p.teamSize ?? 0);

/**
 * The team a wave of a run counts for: the largest one of the run up to here,
 * as the plugin's `Rating_Team`. With a player gone, the chat still compares the
 * wave with the times of the whole team, and sends the robots' health for it.
 * `team` is the one of the wave itself (`sentTeam`).
 */
export async function runTeamSize(
	ctx: EventCtx,
	sessionId: ObjectId,
	team: number
): Promise<number> {
	const larger = await NovusWaveModel.findOne(
		{ sessionId, success: true, teamSize: { $gt: team } },
		{ _id: 0, teamSize: 1 },
		{ session: ctx.session }
	)
		.sort({ teamSize: -1 })
		.lean<{ teamSize: number }>();
	return larger?.teamSize ?? team;
}

export async function bestMission(
	ctx: EventCtx,
	field: TimeField
): Promise<SavedTime | null> {
	return await NovusMissionCompletionModel.findOne(
		{ ...sameGroup(field), unranked: "" },
		BEST_FIELDS,
		{ session: ctx.session }
	)
		.sort({ time: 1 })
		.lean<SavedTime>();
}

/** How a game server sends a wave's time. Older plugins send no milliseconds. */
interface SentWave {
	durationMs?: number;
	durationSec: number;
}

/** How a game server sends a mission's time. */
interface SentMission {
	durationSec: number;
	fightMs?: number;
	fightSec?: number;
}

/** The seconds a wave took, with the part of a second when it was sent. */
export const waveSeconds = ({ durationMs, durationSec }: SentWave): number =>
	durationMs === undefined ? durationSec : durationMs / 1000;

/**
 * The seconds a mission took: its won waves only, without lost tries and breaks.
 * Plugins from before that rule send the full run as `durationSec`.
 */
export const missionSeconds = (p: SentMission): number =>
	p.fightMs ? p.fightMs / 1000 : p.fightSec || p.durationSec;

/** True for a time sent in milliseconds; older rows have no value. */
export const isExact = (p: {
	durationMs?: number;
	fightMs?: number;
}): true | undefined =>
	p.durationMs !== undefined || p.fightMs ? true : undefined;

/** A ranked time that is the first or beats the best; an equal time does not. */
export function isRecord(
	run: { seconds: number; unranked?: string },
	best: SavedTime | null
): boolean {
	return run.unranked === "" && (best === null || run.seconds < best.time);
}

/** The classes a wave row says were played, lowest code first; none when unknown. */
export const classesOf = (row: {
	class?: number;
	classes?: number[];
}): number[] =>
	(row.classes?.length ? row.classes : [row.class ?? 0])
		.filter((code) => code > 0)
		.sort((a, b) => a - b);

/** The classes each player had in these rows. A player without one is left out. */
export function classesByPlayer(
	rows: readonly { class?: number; classes?: number[]; steamId: string }[]
): Map<string, number[]> {
	const out = new Map<string, number[]>();
	for (const row of rows) {
		const classes = [...(out.get(row.steamId) ?? []), ...classesOf(row)];
		if (classes.length > 0) {
			out.set(
				row.steamId,
				[...new Set(classes)].sort((a, b) => a - b)
			);
		}
	}
	return out;
}

/** How long a player was away in a run, lost tries included (#1985). */
export interface AwayTime {
	afkSec: number;
	/** Won waves that do not count for them. */
	afkWaves: number;
	aliveSec: number;
}

/** What a game server or a run says about one player's part in it. */
interface Part {
	afkSec?: number;
	aliveSec?: number;
	class?: number;
	classes?: readonly number[];
	steamId: string;
}

/** The players a wave or a run does not count for, and how long each was away. */
export const awayPlayers = (players: readonly Part[]) =>
	players
		.filter((player) => isMvmAfk(player) || hadNoClass(player))
		.map(({ afkSec = 0, aliveSec = 0, steamId }) => ({
			afkSec,
			aliveSec,
			steamId,
		}));

/** The players whose times the server sent; the others are left out. */
function awayTimes(
	rows: readonly {
		afkSec?: number;
		aliveSec?: number;
		steamId: string;
	}[]
): Map<string, Omit<AwayTime, "afkWaves">> {
	const out = new Map<string, Omit<AwayTime, "afkWaves">>();
	for (const { afkSec = 0, aliveSec, steamId } of rows) {
		if (aliveSec !== undefined) {
			const sum = out.get(steamId) ?? { afkSec: 0, aliveSec: 0 };
			sum.afkSec += afkSec;
			sum.aliveSec += aliveSec;
			out.set(steamId, sum);
		}
	}
	return out;
}

/**
 * The largest team of the run's won waves, each player's number of them without
 * the ones they were AFK in, how long each was away, and the classes each
 * played in the run, lost tries included (#1893): an empty list for a player
 * who had none in all of it (#3179), nothing when nobody knows.
 */
export async function runShare(
	ctx: EventCtx,
	sessionId: ObjectId
): Promise<{
	away: Map<string, AwayTime>;
	classes: Map<string, number[]>;
	teamSize: number;
	waves: Map<string, number>;
}> {
	const rows = await NovusWaveModel.find(
		{ sessionId },
		{
			_id: 0,
			afk: 1,
			afkSec: 1,
			aliveSec: 1,
			class: 1,
			classes: 1,
			steamId: 1,
			success: 1,
			teamSize: 1,
			wave: 1,
		},
		{ session: ctx.session }
	).lean<
		{
			afk?: boolean;
			afkSec?: number;
			aliveSec?: number;
			class?: number;
			classes?: number[];
			steamId: string;
			success?: boolean;
			teamSize?: number;
			wave: number;
		}[]
	>();
	const won = rows.filter((row) => row.success);
	const wavesOf = (own: typeof rows) => new Set(own.map(({ wave }) => wave));
	const waves = new Map<string, number>();
	const away = new Map<string, AwayTime>();
	const times = awayTimes(rows);
	for (const [steamId, own] of Map.groupBy(won, (row) => row.steamId)) {
		waves.set(steamId, wavesOf(own.filter((row) => !row.afk)).size);
	}
	for (const [steamId, time] of times) {
		const all = wavesOf(won.filter((row) => row.steamId === steamId)).size;
		away.set(steamId, {
			...time,
			afkWaves: all - (waves.get(steamId) ?? 0),
		});
	}
	const classes = classesByPlayer(rows);
	for (const [steamId, own] of Map.groupBy(rows, (row) => row.steamId)) {
		// The wave is marked when it is saved: a row does not keep an empty list.
		if (!classes.has(steamId) && own.every((row) => row.afk)) {
			classes.set(steamId, []);
		}
	}
	return {
		away,
		classes,
		teamSize: Math.max(0, ...won.map((row) => row.teamSize ?? 0)),
		waves,
	};
}
