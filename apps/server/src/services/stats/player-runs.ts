// The finished MvM runs of one player (#1983): what they come to, their best
// run of each mission and mode, and the place a run has on its board. The list
// itself: ./mission-runs. One run is a row per player, as the recorder saves it.
import type { PlayerRunsSummary } from "@hype/contracts/mission-runs";
import { missionTimeGroup } from "@hype/contracts/mission-times";
import { type mongoose, NovusMissionCompletionModel } from "@hype/db";

import { NOT_AFK } from "../game/presentation-gamemodes/mvm-times";
import { cached, STALE_MS } from "./cache";
import { PLAYED, whoPlayed } from "./mission-played";
import { mapKey, missionId, RANKED } from "./mission-records";
import { runMissions, savedKey, WITH_PAGE } from "./mission-run-item";

type Id = mongoose.Types.ObjectId;

const CACHE_MS = 60_000;
/** Runs of one player read. */
const MAX_RUNS = 5000;

interface Timed {
	completedAt: Date;
	time: number;
}

/** Board order, as `byTime` of ./mission-times: faster, then first. */
export const faster = (a: Timed, b: Timed): number =>
	a.time - b.time || a.completedAt.getTime() - b.completedAt.getTime();

interface Saved {
	extendedUpgrades?: unknown;
	map: string;
	popfile?: string;
	x1000?: unknown;
}

export const missionOf = ({
	map,
	popfile,
}: Pick<Saved, "map" | "popfile">): string =>
	missionId({ map, popfile: popfile ?? "" });

/** The board of a run: its mission at its difficulty. */
const boardOf = (run: Saved): string =>
	`${missionOf(run)}:${
		missionTimeGroup(run.x1000 === true, run.extendedUpgrades === true).best
	}`;

interface RankedRun extends Saved, Timed {
	_id: Id;
	rows: { afk?: unknown; afkSec?: unknown; steamId: string }[];
}

/** The place of the best ranked run of each team, by run. 1 is the record. */
export const boardPlaces = (): Promise<ReadonlyMap<string, number>> =>
	cached(
		"mission-runs:places",
		CACHE_MS,
		async () => {
			const runs = await NovusMissionCompletionModel.aggregate<RankedRun>([
				{ $match: { ...RANKED, map: WITH_PAGE.map } },
				// One row per player of a run: the run first.
				{
					$group: {
						_id: "$sessionId",
						completedAt: { $first: "$completedAt" },
						extendedUpgrades: { $first: "$extendedUpgrades" },
						map: { $first: "$map" },
						popfile: { $first: "$popfile" },
						rows: {
							$push: { afk: "$afk", afkSec: "$afkSec", steamId: "$steamId" },
						},
						time: { $first: "$time" },
						x1000: { $first: "$x1000" },
					},
				},
			]);
			const places = new Map<string, number>();
			for (const board of Map.groupBy(runs, boardOf).values()) {
				const teams = new Set<string>();
				for (const run of board.sort(faster)) {
					// The team as the board names it: without who never played.
					const team = [
						...new Set(whoPlayed(run.rows).map((row) => row.steamId)),
					]
						.sort()
						.join(",");
					if (!teams.has(team)) {
						teams.add(team);
						places.set(String(run._id), teams.size);
					}
				}
			}
			return places;
		},
		STALE_MS
	);

/** What a player has on one board. */
export interface OwnBoard {
	/** Their best time, known to the millisecond. */
	exact?: true;
	/** The best place of a team of theirs, 1 for the record. */
	rank?: number;
	seconds: number;
	teamSize?: number;
}

export interface PlayerRuns {
	/** Their fastest ranked run of each mission and mode. */
	best: Id[];
	/** Each board they have a ranked run on: `<mission id>:<group>`. */
	boards: ReadonlyMap<string, OwnBoard>;
	/** Maps with a run of theirs that counts. */
	maps: string[];
	/** Maps with any run of theirs, the ones that do not count too. */
	mapsOfAll: string[];
	summary: PlayerRunsSummary;
}

interface OwnRun extends Saved {
	/** Away for too much of it: it is not one of their finished ones (#1985). */
	afk?: boolean;
	invalid?: unknown;
	sessionId: Id;
}

const OWN_FIELDS = {
	_id: 0,
	extendedUpgrades: 1,
	map: 1,
	popfile: 1,
	sessionId: 1,
	x1000: 1,
} as const;

/** Every run of a player with a page, the ones that do not count too. */
export const ownRuns = (steamId: string): Promise<OwnRun[]> =>
	NovusMissionCompletionModel.find(
		{ ...WITH_PAGE, ...PLAYED, steamId },
		{ ...OWN_FIELDS, afk: 1, invalid: 1 }
	)
		.limit(MAX_RUNS)
		.lean<OwnRun[]>();

/** A row whose `invalid` says nothing counts. */
const counts = (run: OwnRun): boolean => typeof run.invalid !== "string";

/** One of their finished runs: it counts, and they were not away for it. */
export const isFinished = (run: OwnRun): boolean => counts(run) && !run.afk;

interface OwnRankedRun extends OwnRun, Timed {
	exact?: unknown;
	stars?: unknown;
	teamSize?: unknown;
}

/** The ranked runs: the fastest and the most stars of each board. */
function bestOf(ranked: readonly OwnRankedRun[]) {
	const best = new Map<string, Id>();
	const stars = new Map<string, number>();
	for (const run of ranked.toSorted(faster)) {
		const board = boardOf(run);
		if (!best.has(board)) {
			best.set(board, run.sessionId);
		}
		if (typeof run.stars === "number") {
			stars.set(board, Math.max(stars.get(board) ?? 0, run.stars));
		}
	}
	return { best: [...best.values()], stars: [...stars.values()] };
}

/** Their best time and their best place on each board. */
function boardsOf(
	ranked: readonly OwnRankedRun[],
	places: ReadonlyMap<string, number>
): Map<string, OwnBoard> {
	const boards = new Map<string, OwnBoard>();
	for (const run of ranked.toSorted(faster)) {
		const key = boardOf(run);
		const board = boards.get(key) ?? {
			...(run.exact === true ? { exact: true } : {}),
			...(typeof run.teamSize === "number" ? { teamSize: run.teamSize } : {}),
			seconds: run.time,
		};
		const rank = places.get(String(run.sessionId));
		if (rank !== undefined && rank < (board.rank ?? Number.POSITIVE_INFINITY)) {
			board.rank = rank;
		}
		boards.set(key, board);
	}
	return boards;
}

/** Everything about a player's finished runs that is not one of them. */
export const playerRuns = (steamId: string): Promise<PlayerRuns> =>
	cached(`mission-runs:player:${steamId}`, CACHE_MS, async () => {
		const [all, ranked, places, missions] = await Promise.all([
			ownRuns(steamId),
			NovusMissionCompletionModel.find(
				{ ...RANKED, ...NOT_AFK, map: WITH_PAGE.map, steamId },
				{
					...OWN_FIELDS,
					completedAt: 1,
					exact: 1,
					stars: 1,
					teamSize: 1,
					time: 1,
				}
			)
				.limit(MAX_RUNS)
				.lean<OwnRankedRun[]>(),
			boardPlaces(),
			runMissions(),
		]);
		const counting = all.filter(counts);
		const finished = all.filter(isFinished);
		const mapsOf = (runs: readonly OwnRun[]) => [
			...new Set(
				runs.map(
					(run) => missions.get(savedKey(run))?.mission.map ?? mapKey(run.map)
				)
			),
		];
		const { best, stars } = bestOf(ranked);
		const ranks = ranked.flatMap(
			(run) => places.get(String(run.sessionId)) ?? []
		);
		return {
			best,
			boards: boardsOf(ranked, places),
			maps: mapsOf(counting),
			mapsOfAll: mapsOf(all),
			summary: {
				bestRank: ranks.length > 0 ? Math.min(...ranks) : null,
				missions: new Set(finished.map(missionOf)).size,
				records: ranks.filter((rank) => rank === 1).length,
				runs: finished.length,
				stars: stars.reduce((sum, count) => sum + count, 0),
			},
		};
	});
