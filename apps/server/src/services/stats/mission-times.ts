// MvM mission times (#1443), Machine Attacks first: the fastest teams on each
// mission. Read only, straight from the completion rows
// (`novus_mission_completions`, one per player of a finished run); the
// recorder is services/game/presentation-gamemodes/mvm.ts.
//
// The recorder decides which runs are ranked and says so in `unranked`: ""
// is a ranked run, a word is the reason it is not (cheats, skipped, admin,
// cash, settings, late). A row without the field is older than those rules
// and never on a board. x1000 is a difficulty of its own, with its own boards.
import type {
	MissionTimeMission,
	MissionTimeRow,
	MissionTimesBoard,
} from "@hype/contracts/mission-times";
import {
	type mongoose,
	NovusMissionCompletionModel,
	ProfileModel,
} from "@hype/db";
import { MVM_CHALLENGE_PACKS } from "@hype/game-contract";

import { logEvent } from "../../lib/request-log";
import { cached, STALE_MS } from "./cache";
import {
	addNameTags,
	PLAYER_PROJECTION,
	type ProfileLean,
	playerRef,
} from "./player-ref";

/** Teams on a board. */
export const MISSION_TIME_ROWS = 25;
/** The fastest completion rows read for a board (one per player of a run). */
const MAX_ROWS = 5000;
/** Map and difficulty pairs read for the list of missions. */
const MAX_BESTS = 1000;
/** The recorder's own limit: a run at it was cut to it (contract `durationSec`). */
const MAX_SECONDS = 43_200;
const RUNS_CACHE_MS = 5 * 60_000;
const BOARD_CACHE_MS = 60_000;
const LIVE_CACHE_MS = 60_000;

/* -------------------------------- missions -------------------------------- */

/** The missions with a board, in play order. Each has maps of its own. */
const MISSIONS = Object.entries(MVM_CHALLENGE_PACKS.ma.missions).map(
	([id, { maps, name }]) => ({ id, maps, name })
);

export const MISSION_TIME_IDS = MISSIONS.map((mission) => mission.id) as [
	string,
	...string[],
];

/**
 * The popfile of an episode's own mission (`mvm_ma_ep2_3_v4_int_default`).
 * Another mission on the same map is not that episode and has no board.
 */
const OWN_POPFILE = /_default$/i;

/**
 * The mission of a map (any version of it) and popfile, `null` when it has no
 * board.
 */
export function missionOf(map: string, popfile: string): string | null {
	const name = map.toLowerCase();
	const found = MISSIONS.find((mission) =>
		mission.maps.some((prefix) => name.startsWith(prefix))
	);
	return found && OWN_POPFILE.test(popfile) ? found.id : null;
}

/** The maps of a mission, every version, as an index can look them up. */
const mapsOf = (missions: readonly { maps: readonly string[] }[]) => ({
	$in: missions.flatMap(({ maps }) =>
		maps.map((prefix) => new RegExp(`^${prefix}`))
	),
});

/** The completion rows of ranked runs with a real time, on these missions. */
const rankedRows = (missions: readonly { maps: readonly string[] }[]) => ({
	map: mapsOf(missions),
	popfile: OWN_POPFILE,
	sessionId: { $type: "objectId" },
	// Not missing, not unknown (-1), not cut to the recorder's limit.
	time: { $gt: 1, $lt: MAX_SECONDS },
	unranked: "",
	x1000: { $type: "bool" },
});

/* ---------------------------------- order --------------------------------- */

export interface MissionRun {
	completedAt: Date;
	creditGrade?: string;
	/** The team at the finish, lowest SteamID first. */
	players: { steamId: string; wavesPlayed?: number }[];
	seconds: number;
	stars?: number;
	/** Waves the mission has. */
	waves?: number;
}

/** Board order: faster first, then the team that did it first. */
export const byTime = (a: MissionRun, b: MissionRun): number =>
	a.seconds - b.seconds || a.completedAt.getTime() - b.completedAt.getTime();

/** The best run of each team, fastest first (a team is the same players). */
export function bestPerTeam(runs: readonly MissionRun[]): MissionRun[] {
	const best = new Map<string, MissionRun>();
	for (const run of runs.toSorted(byTime)) {
		const team = run.players.map((player) => player.steamId).join(",");
		if (!best.has(team)) {
			best.set(team, run);
		}
	}
	return [...best.values()].slice(0, MISSION_TIME_ROWS);
}

/* ---------------------------------- reads --------------------------------- */

/** A completion row's fields a run is made of. */
interface RunRow {
	completedAt: Date;
	creditGrade?: unknown;
	stars?: unknown;
	steamId: string;
	time: number;
	waves?: unknown;
	wavesPlayed?: unknown;
}

/** The first number a run's rows have in a field. */
const numberIn = (rows: readonly RunRow[], key: "stars" | "waves") =>
	rows.map((row) => row[key]).find((value) => typeof value === "number");

/** One run from its rows. The recorder saves the same run fields on each. */
export function toRun(rows: readonly [RunRow, ...RunRow[]]): MissionRun {
	const [first] = rows;
	const waves = numberIn(rows, "waves");
	const stars = numberIn(rows, "stars");
	const grade = rows
		.map((row) => row.creditGrade)
		.find((value) => typeof value === "string" && value !== "");
	const players = new Map(
		rows.map(({ steamId, wavesPlayed }) => [
			steamId,
			{
				steamId,
				...(typeof wavesPlayed === "number" ? { wavesPlayed } : {}),
			},
		])
	);
	return {
		completedAt: first.completedAt,
		players: [...players.values()].sort((a, b) =>
			a.steamId.localeCompare(b.steamId)
		),
		seconds: first.time,
		...(typeof grade === "string" ? { creditGrade: grade } : {}),
		...(stars === undefined ? {} : { stars }),
		...(waves === undefined ? {} : { waves }),
	};
}

/** The best runs of a mission at one difficulty. */
async function readRuns(
	mission: (typeof MISSIONS)[number],
	x1000: boolean
): Promise<MissionRun[]> {
	const runs = await NovusMissionCompletionModel.aggregate<{
		_id: mongoose.Types.ObjectId;
		rows: [RunRow, ...RunRow[]];
	}>([
		{ $match: { ...rankedRows([mission]), x1000 } },
		{ $sort: { time: 1, completedAt: 1, _id: 1 } },
		{ $limit: MAX_ROWS },
		{
			$group: {
				_id: "$sessionId",
				rows: {
					$push: {
						completedAt: "$completedAt",
						// Stars and grade come with #1483: a missing field stays missing.
						creditGrade: "$creditGrade",
						stars: "$stars",
						steamId: "$steamId",
						time: "$time",
						waves: "$waves",
						wavesPlayed: "$wavesPlayed",
					},
				},
			},
		},
	]);
	return bestPerTeam(runs.map((run) => toRun(run.rows)));
}

interface Bests {
	normal: number | null;
	x1000: number | null;
}

/** The fastest ranked time of every mission at each difficulty. */
const missionBests = (): Promise<Map<string, Bests>> =>
	cached(
		"mission-times:bests",
		RUNS_CACHE_MS,
		async () => {
			const rows = await NovusMissionCompletionModel.aggregate<{
				_id: { map: string; popfile: string; x1000: boolean };
				seconds: number;
			}>([
				{ $match: rankedRows(MISSIONS) },
				{
					$group: {
						_id: { map: "$map", popfile: "$popfile", x1000: "$x1000" },
						seconds: { $min: "$time" },
					},
				},
				{ $limit: MAX_BESTS },
			]);
			const bests = new Map<string, Bests>(
				MISSION_TIME_IDS.map((id) => [id, { normal: null, x1000: null }])
			);
			for (const { _id, seconds } of rows) {
				const best = bests.get(missionOf(_id.map, _id.popfile) ?? "");
				if (best) {
					const key = _id.x1000 ? "x1000" : "normal";
					best[key] = Math.min(best[key] ?? seconds, seconds);
				}
			}
			return bests;
		},
		STALE_MS
	);

/**
 * Whether any mission has a ranked time: the `missionTimes` switch of
 * GET /api/core/flags/switches, so no page links to boards that are all
 * empty. A failed read is false and is not cached.
 */
export async function missionTimesLive(): Promise<boolean> {
	try {
		return await cached("mission-times:live", LIVE_CACHE_MS, async () => {
			const found = await NovusMissionCompletionModel.aggregate([
				{ $match: rankedRows(MISSIONS) },
				{ $limit: 1 },
				{ $project: { _id: 1 } },
			]);
			return found.length > 0;
		});
	} catch (error) {
		logEvent("warn", { action: "mission_times.live_read_failed" }, error);
		return false;
	}
}

/* ---------------------------------- board --------------------------------- */

/** The rows of a board with the player cards of each team. */
async function boardRows(
	runs: readonly MissionRun[]
): Promise<MissionTimeRow[]> {
	const steamIds = new Set(
		runs.flatMap((run) => run.players.map((player) => player.steamId))
	);
	const profiles = await ProfileModel.find({ steamId: { $in: [...steamIds] } })
		.select(PLAYER_PROJECTION)
		.lean<ProfileLean[]>();
	// One card per player, shared by all their runs.
	const cards = new Map(
		profiles.map((profile) => [
			profile.steamId,
			{ player: playerRef(profile), profile },
		])
	);
	await addNameTags([...cards.values()]);
	return runs.map(({ completedAt, players, ...run }, index) => ({
		...run,
		completedAt: completedAt.toISOString(),
		players: players.map((player) => ({
			...player,
			player: cards.get(player.steamId)?.player ?? null,
		})),
		rank: index + 1,
	}));
}

/**
 * The board of a mission at a difficulty. Without a mission it is the first
 * one somebody has a time on (the first of all while nobody has). The x1000
 * board shows when it is asked for, or when the mission has only x1000 times;
 * never on a mission without any. `decorate` adds the name tags and marks of
 * the route once per cached board.
 */
export async function missionTimesBoard(
	wanted: { mission?: string; x1000?: boolean },
	decorate: (rows: MissionTimeRow[]) => Promise<unknown>
): Promise<MissionTimesBoard> {
	const bests = await missionBests();
	const missions = MISSIONS.map(
		({ id, name }): MissionTimeMission => ({
			bestSeconds: bests.get(id)?.normal ?? null,
			id,
			name,
			x1000BestSeconds: bests.get(id)?.x1000 ?? null,
		})
	);
	const mission =
		missions.find((m) => m.id === wanted.mission) ??
		missions.find((m) => m.bestSeconds !== null) ??
		missions.find((m) => m.x1000BestSeconds !== null) ??
		(missions[0] as MissionTimeMission);
	const x1000 =
		mission.x1000BestSeconds !== null &&
		(wanted.x1000 ?? mission.bestSeconds === null);
	const played = MISSIONS.find((m) => m.id === mission.id);
	const items = await cached(
		`mission-times:board:${mission.id}:${x1000 ? "x1000" : "normal"}`,
		BOARD_CACHE_MS,
		async () => {
			const rows = await boardRows(played ? await readRuns(played, x1000) : []);
			await decorate(rows);
			return rows;
		}
	);
	return { items, mission, missions, x1000 };
}
