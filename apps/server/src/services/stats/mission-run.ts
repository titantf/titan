// One finished MvM run with everything that was recorded about it (#1893):
// every try of every wave, who was there, their classes and what they did.
import {
	MISSION_CLASSES,
	MISSION_RUN_STAT_KEYS,
	type MissionClass,
	type MissionRunDetail,
	type MissionRunPlayer,
	type MissionRunStat,
	type MissionRunTry,
	type MissionStats,
} from "@hype/contracts/mission-runs";
import type { PlayerRef } from "@hype/contracts/stats";
import { mongoose, NovusWaveModel } from "@hype/db";
import { isMvmAfk } from "@hype/game-contract";

import { notFound } from "../../lib/http";
import { cached } from "./cache";
import { whoPlayed } from "./mission-played";
import {
	missionOfRun,
	rewardsOf,
	runItem,
	runRows,
	type SavedRunRow,
} from "./mission-run-item";
import { runServers } from "./mission-servers";
import { type AwayRow, afkOf, classNames, playerCards } from "./mission-times";
import { boardPlaces } from "./player-runs";

type Id = mongoose.Types.ObjectId;

const RUN_CACHE_MS = 60_000;
/** Wave rows read of a run (one per player and try). */
const MAX_WAVE_ROWS = 5000;

/** A saved row of a wave: one player in one try. */
interface TryRow extends AwayRow, Partial<Record<MissionRunStat, unknown>> {
	class?: number;
	classes?: number[];
	exact?: boolean;
	map?: string;
	playedAt: Date;
	popfile?: string;
	serverId?: Id;
	stars?: unknown;
	steamId: string;
	success?: boolean;
	time: number;
	wave: number;
}

const TRY_FIELDS = {
	_id: 0,
	afk: 1,
	afkSec: 1,
	aliveSec: 1,
	class: 1,
	classes: 1,
	exact: 1,
	map: 1,
	playedAt: 1,
	popfile: 1,
	serverId: 1,
	stars: 1,
	steamId: 1,
	success: 1,
	time: 1,
	wave: 1,
	...(Object.fromEntries(
		MISSION_RUN_STAT_KEYS.map((stat) => [stat, 1])
	) as Record<MissionRunStat, 1>),
} as const;

/**
 * The stats this run was saved with. The rows have a 0 for what an older
 * plugin did not send, so a number nobody has is not shown. The healing has no
 * such 0.
 */
const recordedStats = (rows: readonly TryRow[]): MissionRunStat[] =>
	MISSION_RUN_STAT_KEYS.filter((stat) =>
		rows.some((row) => {
			const value = row[stat];
			return typeof value === "number" && (stat === "healing" || value > 0);
		})
	);

/** The recorded stats of these rows, added up. */
function statsOf(
	rows: readonly TryRow[],
	recorded: readonly MissionRunStat[]
): MissionStats {
	const stats: MissionStats = {};
	for (const stat of recorded) {
		const values = rows
			.map((row) => row[stat])
			.filter((value) => typeof value === "number");
		if (values.length > 0) {
			stats[stat] = Math.round(values.reduce((sum, value) => sum + value, 0));
		}
	}
	return stats;
}

const codesOf = (row: TryRow): number[] =>
	row.classes?.length ? row.classes : [row.class ?? 0];

/** Every class of these rows, in TF2's order. */
function classesOf(rows: readonly TryRow[]): { classes?: MissionClass[] } {
	const { classes = [] } = classNames(rows.flatMap(codesOf));
	const known = MISSION_CLASSES.filter((name) => classes.includes(name));
	return known.length > 0 ? { classes: known } : {};
}

const byDamage = (
	a: { stats: MissionStats; steamId: string },
	b: { stats: MissionStats; steamId: string }
) =>
	(b.stats.damage ?? 0) - (a.stats.damage ?? 0) ||
	a.steamId.localeCompare(b.steamId);

const wavesOf = (rows: readonly TryRow[]): number =>
	new Set(rows.map((row) => row.wave)).size;

/** The time a player was away in all these tries; `afkWaves` do not count. */
function awayOf(rows: readonly TryRow[], afkWaves: number): AwayRow {
	const sum = { afkSec: 0, aliveSec: 0 };
	for (const { afkSec, aliveSec } of rows) {
		sum.afkSec += typeof afkSec === "number" ? afkSec : 0;
		sum.aliveSec += typeof aliveSec === "number" ? aliveSec : 0;
	}
	return { ...sum, afk: isMvmAfk(sum), afkWaves };
}

/** Each try once: its rows are saved with the same moment. */
function triesOf(
	rows: readonly TryRow[],
	recorded: readonly MissionRunStat[],
	counts: boolean
): MissionRunTry[] {
	const tries = Map.groupBy(
		rows,
		(row) => `${row.wave}:${row.playedAt.getTime()}`
	);
	return [...tries.values()].flatMap((team) => {
		const [first] = team;
		if (!first) {
			return [];
		}
		return [
			{
				...(first.exact ? { exact: true as const } : {}),
				...(counts && typeof first.stars === "number"
					? { stars: first.stars }
					: {}),
				playedAt: first.playedAt.toISOString(),
				players: whoPlayed(team)
					.map((row) => ({
						...afkOf(row),
						...classesOf([row]),
						stats: statsOf([row], recorded),
						steamId: row.steamId,
					}))
					.sort(byDamage),
				seconds: first.time,
				wave: first.wave,
				won: first.success === true,
			},
		];
	});
}

/** The waves of the run's own mission, as they were played. */
async function readTries(sessionId: Id, run: SavedRunRow): Promise<TryRow[]> {
	const rows = await NovusWaveModel.find({ sessionId }, TRY_FIELDS)
		.limit(MAX_WAVE_ROWS)
		.lean<TryRow[]>();
	return (
		rows
			// Waves from before the ranked rules do not name their mission.
			.filter(
				(row) =>
					!row.map ||
					(row.map === run.map && (row.popfile ?? "") === (run.popfile ?? ""))
			)
			.sort(
				(a, b) => a.playedAt.getTime() - b.playedAt.getTime() || a.wave - b.wave
			)
	);
}

async function readRun(
	id: string,
	decorate: (players: PlayerRef[]) => Promise<unknown>
): Promise<MissionRunDetail> {
	const sessionId = new mongoose.Types.ObjectId(id);
	const [saved] = await runRows([sessionId]);
	if (!saved) {
		throw notFound("No such run");
	}
	const [first] = saved;
	const [rows, mission, servers, places] = await Promise.all([
		readTries(sessionId, first),
		missionOfRun(first),
		runServers(),
		boardPlaces(),
	]);
	const rank = places.get(String(sessionId));
	const serverId = first.serverId ?? rows.find((row) => row.serverId)?.serverId;
	const { players: team, ...run } = runItem(
		[{ ...first, serverId }, ...saved.slice(1)],
		mission,
		servers
	);
	const finished = new Map(team.map((player) => [player.steamId, player]));
	const played = Map.groupBy(whoPlayed(rows), (row) => row.steamId);
	const steamIds = new Set([...finished.keys(), ...played.keys()]);
	const cards = await playerCards(steamIds);
	await decorate([...cards.values()]);
	const stats = recordedStats(rows);
	const tries = triesOf(rows, stats, run.status !== "invalid");
	const earned = rewardsOf(run.status === "ranked" ? saved : []);
	const playerOf = (steamId: string): MissionRunPlayer => {
		const own = played.get(steamId) ?? [];
		const won = own.filter((row) => row.success);
		const counted = wavesOf(won.filter((row) => row.afk !== true));
		const rewards = earned.get(steamId);
		return {
			...(own.length > 0 ? { wavesPlayed: counted } : {}),
			...afkOf(awayOf(own, wavesOf(won) - counted)),
			...finished.get(steamId),
			...classesOf(own),
			finished: finished.has(steamId),
			player: cards.get(steamId) ?? null,
			...(rewards ? { rewards } : {}),
			stats: statsOf(own, stats),
			steamId,
		};
	};
	return {
		...run,
		...(rank === undefined ? {} : { rank }),
		lostTries: tries.filter((one) => !one.won).length,
		players: [...steamIds]
			.map(playerOf)
			.sort(
				(a, b) => Number(b.finished) - Number(a.finished) || byDamage(a, b)
			),
		stats,
		tries,
	};
}

/** A run by its id; 404 for one nobody finished. */
export const missionRunDetail = (
	id: string,
	decorate: (players: PlayerRef[]) => Promise<unknown>
): Promise<MissionRunDetail> =>
	cached(`mission-runs:run:${id.toLowerCase()}`, RUN_CACHE_MS, () =>
		readRun(id, decorate)
	);
