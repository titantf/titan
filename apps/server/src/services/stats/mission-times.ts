// The records of one MvM mission (#1443): the fastest teams with the waves of
// their run, and the best time of each wave. Read only, straight from the
// recorder's rows (`novus_mission_completions`, `novus_waves`: one per player).
// Which missions there are, and what a ranked row is: ./mission-records. The
// waves: ./mission-waves.
import {
	MISSION_CLASSES,
	type MissionClass,
} from "@hype/contracts/mission-runs";
import {
	type MissionAfk,
	type MissionInvalid,
	type MissionInvalidReason,
	type MissionInvalidRun,
	type MissionOlderRun,
	type MissionPlayedOn,
	type MissionRunWave,
	type MissionTimeRow,
	type MissionTimesBoard,
	type MissionWaveBest,
	missionTimeGroup,
	openingGroup,
	UNKNOWN_VERSION,
} from "@hype/contracts/mission-times";
import type { PlayerRef } from "@hype/contracts/stats";
import {
	type mongoose,
	NovusMissionCompletionModel,
	ProfileModel,
} from "@hype/db";

import { notFound } from "../../lib/http";
import { listSeasons } from "../progression/seasons/seasons";
import { missionNow } from "../servers/map-pools/renames";
import { cached } from "./cache";
import { whoPlayed } from "./mission-played";
import {
	type Choice,
	INVALID,
	missionIn,
	missionRecords,
	missionsOfMap,
	OLDER,
	playedMissions,
	rowsOf,
} from "./mission-records";
import { playedOn, type VersionRow, versionsOf } from "./mission-versions";
import { readBestWaves, wavesOf } from "./mission-waves";
import {
	addNameTags,
	PLAYER_PROJECTION,
	type ProfileLean,
	playerRef,
} from "./player-ref";

type Id = mongoose.Types.ObjectId;

/** Teams on a board. */
export const MISSION_TIME_ROWS = 25;
/** The fastest completion rows read for a board (one per player of a run). */
const MAX_ROWS = 5000;
const BOARD_CACHE_MS = 60_000;

/* ---------------------------------- order --------------------------------- */

export interface MissionRun extends MissionPlayedOn {
	completedAt: Date;
	creditGrade?: string;
	/** The time is known to the millisecond. */
	exact?: true;
	/** Why the run does not count. */
	invalid?: MissionInvalid;
	/** The team at the finish, lowest SteamID first. */
	players: {
		classes?: MissionClass[];
		steamId: string;
		wavesPlayed?: number;
	}[];
	seconds: number;
	/** The run's game, which its waves are saved under. */
	sessionId: Id;
	stars?: number;
	teamSize: number;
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

/* ---------------------------------- runs ---------------------------------- */

/** A completion row's fields a run is made of. */
export interface RunRow extends AwayRow, VersionRow {
	classes?: unknown;
	completedAt: Date;
	creditGrade?: unknown;
	exact?: unknown;
	invalid?: unknown;
	invalidWave?: unknown;
	stars?: unknown;
	steamId: string;
	teamSize?: unknown;
	time: number;
	waves?: unknown;
	wavesPlayed?: unknown;
}

/** What a row says about the time its player was away (#1985). */
export interface AwayRow {
	afk?: unknown;
	afkSec?: unknown;
	afkWaves?: unknown;
	aliveSec?: unknown;
}

/** The time a player was away; nothing when they were not, or nobody counted. */
export function afkOf({ afk, afkSec, afkWaves, aliveSec }: AwayRow): {
	afk?: MissionAfk;
} {
	if (typeof afkSec !== "number" || typeof aliveSec !== "number" || !afkSec) {
		return {};
	}
	return {
		afk: {
			counts: afk !== true,
			of: aliveSec,
			seconds: afkSec,
			...(typeof afkWaves === "number" && afkWaves > 0
				? { waves: afkWaves }
				: {}),
		},
	};
}

type NumberField = "stars" | "teamSize" | "waves";

/** The first number a run's rows have in a field. */
const numberIn = (rows: readonly RunRow[], key: NumberField) =>
	rows
		.map((row) => row[key])
		.find((value): value is number => typeof value === "number");

/** The classes saved as TF2's numbers; nothing when none is known. */
export function classNames(codes: unknown): { classes?: MissionClass[] } {
	const classes = (Array.isArray(codes) ? codes : []).flatMap(
		(code) => MISSION_CLASSES[Number(code) - 1] ?? []
	);
	return classes.length > 0 ? { classes } : {};
}

/** Why a run does not count, from a row of it. */
export function invalidOf(row: { invalid?: unknown; invalidWave?: unknown }): {
	invalid?: MissionInvalid;
} {
	return typeof row.invalid === "string"
		? {
				invalid: {
					reason: row.invalid as MissionInvalidReason,
					...(typeof row.invalidWave === "number"
						? { wave: row.invalidWave }
						: {}),
				},
			}
		: {};
}

/** One run from its rows. The recorder saves the same run fields on each. */
export function toRun(
	sessionId: Id,
	rows: readonly [RunRow, ...RunRow[]]
): MissionRun {
	const [first] = rows;
	const stars = numberIn(rows, "stars");
	const waves = numberIn(rows, "waves");
	const grade = rows
		.map((row) => row.creditGrade)
		.find((value) => typeof value === "string" && value !== "");
	const players = new Map(
		whoPlayed(rows).map(({ classes, steamId, wavesPlayed, ...row }) => [
			steamId,
			{
				...afkOf(row),
				...classNames(classes),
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
		sessionId,
		teamSize: numberIn(rows, "teamSize") ?? players.size,
		...invalidOf(first),
		...playedOn(first),
		...(first.exact === true ? { exact: true as const } : {}),
		...(typeof grade === "string" ? { creditGrade: grade } : {}),
		...(stars === undefined ? {} : { stars }),
		...(waves === undefined ? {} : { waves }),
	};
}

const FASTEST = { time: 1, completedAt: 1, _id: 1 } as const;
const NEWEST = { completedAt: -1, _id: -1 } as const;

/** The runs of these rows, in the time asked for. */
async function runsOf(
	match: Record<string, unknown>,
	span: Choice["span"],
	order: typeof FASTEST | typeof NEWEST = FASTEST
): Promise<MissionRun[]> {
	const runs = await NovusMissionCompletionModel.aggregate<{
		_id: Id;
		rows: [RunRow, ...RunRow[]];
	}>([
		{ $match: { ...match, ...(span ? { completedAt: span } : {}) } },
		{ $sort: order },
		{ $limit: MAX_ROWS },
		{
			$group: {
				_id: "$sessionId",
				rows: {
					$push: {
						afk: "$afk",
						afkSec: "$afkSec",
						afkWaves: "$afkWaves",
						aliveSec: "$aliveSec",
						classes: "$classes",
						completedAt: "$completedAt",
						creditGrade: "$creditGrade",
						exact: "$exact",
						invalid: "$invalid",
						invalidWave: "$invalidWave",
						listVersions: "$listVersions",
						missionHash: "$missionHash",
						mods: "$mods",
						serverVersion: "$serverVersion",
						stars: "$stars",
						steamId: "$steamId",
						teamSize: "$teamSize",
						time: "$time",
						waves: "$waves",
						wavesPlayed: "$wavesPlayed",
					},
				},
			},
		},
	]);
	return runs.map((run) => toRun(run._id, run.rows));
}

/** The best run of each team. */
const readRuns = async (choice: Choice) =>
	bestPerTeam(await runsOf(rowsOf(choice), choice.span));

/** The best run of each team from before the rules, whose rows say less. */
async function readOlder({
	extended,
	savedAs,
	span,
	team,
	version,
	x1000,
}: Choice) {
	if (extended || (version !== null && version !== UNKNOWN_VERSION)) {
		return [];
	}
	const runs = await runsOf(
		{ ...OLDER, $or: missionIn(savedAs), x1000: x1000 || { $ne: true } },
		span
	);
	return bestPerTeam(
		runs.filter((run) => team === null || run.teamSize === team)
	);
}

/** The newest runs that do not count, every one: a team can have more. */
async function readInvalid(choice: Choice): Promise<MissionRun[]> {
	if (!choice.invalid) {
		return [];
	}
	const runs = await runsOf(
		{ ...rowsOf(choice), ...INVALID, x1000: choice.x1000 },
		choice.span,
		NEWEST
	);
	return runs
		.sort((a, b) => b.completedAt.getTime() - a.completedAt.getTime())
		.slice(0, MISSION_TIME_ROWS);
}

/* ---------------------------------- board --------------------------------- */

/** One card per player, shared by all their runs and waves. */
export async function playerCards(
	steamIds: ReadonlySet<string>
): Promise<Map<string, PlayerRef>> {
	const profiles = await ProfileModel.find({ steamId: { $in: [...steamIds] } })
		.select(PLAYER_PROJECTION)
		.lean<ProfileLean[]>();
	const cards = profiles.map((profile) => ({
		player: playerRef(profile),
		profile,
	}));
	await addNameTags(cards);
	return new Map(cards.map(({ player }) => [player.steamId, player]));
}

/** The runs and the best waves of a choice, with their player cards. */
async function readBoard(
	choice: Choice,
	decorate: (players: PlayerRef[]) => Promise<unknown>
): Promise<{
	invalid?: MissionInvalidRun[];
	items: MissionTimeRow[];
	older: MissionOlderRun[];
	unknownVersions: number;
	versions: MissionTimesBoard["versions"];
	waves: MissionWaveBest[];
}> {
	if (choice.savedAs.length === 0) {
		return {
			...(choice.invalid ? { invalid: [] } : {}),
			items: [],
			older: [],
			unknownVersions: 0,
			versions: [],
			waves: [],
		};
	}
	const [runs, invalid, older, waves, versions] = await Promise.all([
		readRuns(choice),
		readInvalid(choice),
		readOlder(choice),
		readBestWaves(choice),
		// Of any team and time: a version that is picked stays in the list.
		versionsOf(rowsOf({ ...choice, team: null, version: null }), choice),
	]);
	const everyone = [...runs, ...invalid, ...older, ...waves].flatMap((run) =>
		run.players.map((player) => player.steamId)
	);
	const [cards, games] = await Promise.all([
		playerCards(new Set(everyone)),
		wavesOf([...runs, ...invalid]),
	]);
	await decorate([...cards.values()]);
	const withCards = <T extends { steamId: string }>(players: readonly T[]) =>
		players.map((player) => ({
			...player,
			player: cards.get(player.steamId) ?? null,
		}));
	const rowOf = ({
		completedAt,
		players,
		sessionId,
		stars,
		...run
	}: MissionRun) => {
		const id = String(sessionId);
		const game = games.get(id);
		const won: MissionRunWave[] = [...(game?.won.values() ?? [])].sort(
			(a, b) => a.wave - b.wave
		);
		// Runs from before the reasons were saved with stars, and lose them here.
		const counts = !run.invalid;
		return {
			...run,
			...(counts && stars !== undefined ? { stars } : {}),
			completedAt: completedAt.toISOString(),
			id,
			lostTries: game?.lost.size ?? 0,
			players: withCards(players),
			waveTimes: counts
				? won
				: won.map(({ exact, seconds, wave }) => ({
						seconds,
						wave,
						...(exact ? { exact } : {}),
					})),
		};
	};
	return {
		...versions,
		...(choice.invalid
			? {
					invalid: invalid.flatMap((run) =>
						run.invalid ? [{ ...rowOf(run), invalid: run.invalid }] : []
					),
				}
			: {}),
		items: runs.map((run, index) => ({ ...rowOf(run), rank: index + 1 })),
		older: older.map(
			({ completedAt, players, seconds, sessionId, teamSize }) => ({
				completedAt: completedAt.toISOString(),
				id: String(sessionId),
				players: withCards(players),
				seconds,
				teamSize,
			})
		),
		waves: waves.map((wave) => ({
			...wave,
			completedAt: wave.completedAt.toISOString(),
			players: withCards(wave.players),
		})),
	};
}

/**
 * The records of a mission (404 for one nobody knows). x1000 runs and runs
 * with the extended upgrades show when they are asked for, or when the mission
 * has only their times. With `invalid` it has the runs that do not count too,
 * apart from the ranked ones. `decorate` adds the name tags and marks of the route
 * once per cached board.
 */
export async function missionTimesBoard(
	wanted: {
		extended?: boolean;
		invalid?: boolean;
		mission: string;
		season?: number;
		team?: number;
		version?: string;
		x1000?: boolean;
	},
	decorate: (players: PlayerRef[]) => Promise<unknown>
): Promise<MissionTimesBoard> {
	const id = missionNow(wanted.mission).toLowerCase();
	const [records, allPlayed, seasons] = await Promise.all([
		missionRecords(),
		playedMissions(),
		listSeasons(),
	]);
	const mission = records.get(id);
	const season = seasons.find((s) => s.number === wanted.season);
	if (!mission) {
		throw notFound("No such mission");
	}
	if (wanted.season !== undefined && !season) {
		throw notFound("No such season");
	}
	const played = allPlayed.get(id);
	const team = wanted.team ?? null;
	const invalid = wanted.invalid ?? false;
	const version = wanted.version ?? null;
	const { best, extended, x1000 } =
		wanted.x1000 === undefined && wanted.extended === undefined
			? openingGroup(mission)
			: missionTimeGroup(wanted.x1000, wanted.extended);
	const board = await cached(
		`mission-times:board:${id}:${best}:${team}:${season?.number ?? "all"}:${version}:${invalid}`,
		BOARD_CACHE_MS,
		() =>
			readBoard(
				{
					extended,
					invalid,
					savedAs: played?.savedAs ?? [],
					span: season ? { $gte: season.startsAt, $lt: season.endsAt } : null,
					team,
					version,
					x1000,
				},
				decorate
			)
	);
	return {
		...board,
		extended,
		mission,
		missions: missionsOfMap(records, mission.map),
		season: season?.number ?? null,
		seasons: seasons.map(({ name, number }) => ({ name, number })),
		team,
		teams: played?.teams[best] ?? [],
		version,
		x1000,
	};
}
