// The MvM Book of a player (#4074): every mission with rewards, which of them
// they finished, their stars, and the star chests and map chests they have or
// miss. It counts nothing itself: the finished runs are the ones of the Runs tab
// (./player-runs), the stars and the chests the ones of the records pages
// (./mission-stars), and which mission counts is the rule of the map chests.
import {
	BOOK_MOST_STARS,
	type BookBest,
	type BookExtraReason,
	type BookMap,
	type BookMine,
	type BookMission,
	type BookNext,
	bookTotals,
	type MissionBook,
} from "@hype/contracts/mission-book";
import type { MissionStarTimes } from "@hype/contracts/mission-stars";
import {
	countsForMapChest,
	MISSION_TIME_GROUPS,
	type MissionTimeMission,
	missionTimeGroup,
} from "@hype/contracts/mission-times";
import { MISSION_TIERS } from "@hype/contracts/staff-map-pools";
import {
	NovusMissionCompletionModel,
	NovusStarRewardModel,
	NovusWaveModel,
} from "@hype/db";
import { MVM_RECORD_REWARDS } from "@hype/game-contract";

import { PAYS_STARS } from "../game/presentation-gamemodes/mvm-star-rewards";
import { starTimesOf } from "../game/presentation-gamemodes/mvm-star-times";
import { NOT_AFK } from "../game/presentation-gamemodes/mvm-times";
import { cached } from "./cache";
import { PLAYED } from "./mission-played";
import {
	mapKey,
	missionId,
	missionNamed,
	missionRecords,
	RANKED,
	type SavedAs,
} from "./mission-records";
import { WITH_PAGE } from "./mission-run-item";
import { myMissionStars, starredMissions } from "./mission-stars";
import { faster, isFinished, missionOf, ownRuns } from "./player-runs";

const CACHE_MS = 60_000;
/** Runs, or missions, of one player read. */
const MAX_ROWS = 5000;

interface RankedRun extends SavedAs {
	completedAt: Date;
	exact?: unknown;
	extendedUpgrades?: unknown;
	mods?: string[];
	teamSize?: number;
	time: number;
	x1000: boolean;
}

/* ---------------------------------- reads --------------------------------- */

const readRanked = (steamId: string) =>
	NovusMissionCompletionModel.find(
		{ ...RANKED, ...NOT_AFK, map: WITH_PAGE.map, steamId },
		{
			_id: 0,
			completedAt: 1,
			exact: 1,
			extendedUpgrades: 1,
			map: 1,
			mods: 1,
			popfile: 1,
			teamSize: 1,
			time: 1,
			x1000: 1,
		}
	)
		.limit(MAX_ROWS)
		.lean<RankedRun[]>();

/** The missions they played a wave of, won or lost. */
async function readTried(steamId: string): Promise<SavedAs[]> {
	const rows = await NovusWaveModel.aggregate<{ _id: SavedAs }>([
		{ $match: { ...WITH_PAGE, ...PLAYED, steamId } },
		{ $group: { _id: { map: "$map", popfile: "$popfile" } } },
		{ $limit: MAX_ROWS },
	]);
	return rows.map(({ _id }) => _id);
}

/** The most stars of each mission that pay chests. */
async function readPayable(steamId: string): Promise<Map<string, number>> {
	const rows = await NovusMissionCompletionModel.aggregate<{
		_id: SavedAs;
		stars: number;
	}>([
		{ $match: { ...PAYS_STARS, map: WITH_PAGE.map, steamId } },
		{
			$group: {
				_id: { map: "$map", popfile: "$popfile" },
				stars: { $max: "$stars" },
			},
		},
		{ $limit: MAX_ROWS },
	]);
	const out = new Map<string, number>();
	for (const { _id, stars } of rows) {
		const id = missionOf(_id);
		out.set(id, Math.max(out.get(id) ?? 0, stars));
	}
	return out;
}

/** The maps whose chest they got. */
async function readMapChests(steamId: string): Promise<Set<string>> {
	const rows = await NovusStarRewardModel.find(
		{ mission: "", star: BOOK_MOST_STARS, steamId },
		{ _id: 0, map: 1 }
	)
		.limit(MAX_ROWS)
		.lean<{ map: string }[]>();
	return new Set(rows.map(({ map }) => mapKey(map)));
}

/* -------------------------------- one mission ------------------------------- */

const groupOf = (run: RankedRun) =>
	missionTimeGroup(run.x1000, run.extendedUpgrades === true);

/** Their fastest run at the first difficulty they have one at. */
function bestOf(runs: readonly RankedRun[]): BookBest | undefined {
	for (const group of MISSION_TIME_GROUPS) {
		const run = runs.find((one) => groupOf(one) === group);
		if (run) {
			return {
				...(run.exact === true ? { exact: true } : {}),
				...(run.teamSize === undefined ? {} : { teamSize: run.teamSize }),
				extended: group.extended,
				seconds: run.time,
				x1000: group.x1000,
			};
		}
	}
}

/** One team size at one difficulty of a mission: what star times are for. */
const fieldKey = (id: string, best: string, teamSize: number) =>
	`${id}:${best}:${teamSize}`;

type StarTimes = ReadonlyMap<string, MissionStarTimes>;

/**
 * The star times that the runs compare with. A run modifier changes them, so
 * runs with one are left out.
 */
async function readStarTimes(runs: readonly RankedRun[]): Promise<StarTimes> {
	const starred = await starredMissions();
	const fields = new Map<string, Parameters<typeof starTimesOf>[0][number]>();
	for (const run of runs) {
		const { teamSize } = run;
		if (teamSize === undefined || run.mods?.length) {
			continue;
		}
		const { best, extended, x1000 } = groupOf(run);
		const id = missionOf(run);
		for (const { map, popfile } of starred.get(id)?.savedAs ?? []) {
			fields.set(`${map}/${popfile}/${best}/${teamSize}`, {
				extendedUpgrades: extended,
				map,
				popfile,
				teamSize,
				x1000,
			});
		}
	}
	const out = new Map<string, MissionStarTimes>();
	for (const { field, times } of await starTimesOf([...fields.values()])) {
		const { best } = missionTimeGroup(field.x1000, field.extendedUpgrades);
		const key = fieldKey(missionId(field), best, field.teamSize);
		if (!out.has(key)) {
			out.set(key, times);
		}
	}
	return out;
}

/** What one star more asks for, where they are closest to it. */
function nextOf(
	id: string,
	stars: number,
	runs: readonly RankedRun[],
	starTimes: StarTimes
): BookNext {
	const next: BookNext = { stars: stars + 1 };
	if (stars === 0) {
		return next; // any ranked run that finishes has one
	}
	for (const run of runs) {
		const { teamSize } = run;
		if (teamSize === undefined || run.mods?.length) {
			continue;
		}
		const { best, extended, x1000 } = groupOf(run);
		const seconds = starTimes.get(fieldKey(id, best, teamSize))?.[
			BOOK_MOST_STARS - next.stars
		];
		if (seconds === undefined) {
			continue;
		}
		const gap = Math.max(0, run.time - seconds);
		if (!next.at || gap < next.at.gap) {
			next.at = { extended, gap, seconds, teamSize, x1000 };
		}
	}
	return next;
}

/* ---------------------------------- book ---------------------------------- */

/** What they have on each mission they played, by id. */
async function readMine(steamId: string): Promise<{
	mine: Map<string, BookMine>;
	savedAs: Map<string, SavedAs>;
}> {
	const [runs, tried, ranked, payable, { items }] = await Promise.all([
		ownRuns(steamId),
		readTried(steamId),
		readRanked(steamId),
		readPayable(steamId),
		myMissionStars(steamId),
	]);
	const starTimes = await readStarTimes(ranked);
	const rankedOf = Map.groupBy(ranked.sort(faster), missionOf);
	const finished = new Set(runs.filter(isFinished).map(missionOf));
	const starsOf = new Map(items.map((item) => [item.id, item]));
	const savedAs = new Map(
		[...runs, ...tried].map(({ map, popfile = "" }) => [
			missionId({ map, popfile }),
			{ map, popfile },
		])
	);
	const mine = new Map<string, BookMine>();
	for (const id of new Set([...savedAs.keys(), ...starsOf.keys()])) {
		const own = rankedOf.get(id) ?? [];
		const best = bestOf(own);
		const stars = Math.max(0, ...Object.values(starsOf.get(id)?.stars ?? {}));
		mine.set(id, {
			...(best ? { best } : {}),
			...(finished.has(id) && stars < BOOK_MOST_STARS
				? { next: nextOf(id, stars, own, starTimes) }
				: {}),
			finished: finished.has(id),
			paid: starsOf.get(id)?.paid ?? [],
			payable: payable.get(id) ?? 0,
			stars,
		});
	}
	return { mine, savedAs };
}

/** Why a mission is not part of the 100%, or undefined for one that is. */
export function extraOf(
	mission: MissionTimeMission
): BookExtraReason | undefined {
	if (countsForMapChest(mission)) {
		return;
	}
	if (mission.unused) {
		return "unused";
	}
	return mission.tooShort ? "short" : "other";
}

const byTier = (a: BookMission, b: BookMission) =>
	Number(a.extra !== undefined) - Number(b.extra !== undefined) ||
	MISSION_TIERS.indexOf(a.tier) - MISSION_TIERS.indexOf(b.tier) ||
	a.name.localeCompare(b.name);

function toMap(
	map: string,
	missions: readonly BookMission[],
	earned: boolean
): BookMap {
	const counted = missions.filter(({ extra }) => extra === undefined);
	const hasChest = counted.length >= MVM_RECORD_REWARDS.map.minMissions;
	return {
		chest:
			hasChest || earned
				? {
						earned,
						left: counted.filter(
							({ mine }) => !mine?.paid.includes(BOOK_MOST_STARS)
						).length,
					}
				: null,
		map,
		missions: missions.toSorted(byTier),
	};
}

/**
 * The book without its owner. A mission that is not part of the 100% is in it
 * only when they played it.
 */
export const missionBook = (
	steamId: string
): Promise<Omit<MissionBook, "owner">> =>
	cached(`mission-book:${steamId}`, CACHE_MS, async () => {
		const [records, { mine, savedAs }, chests] = await Promise.all([
			missionRecords(),
			readMine(steamId),
			readMapChests(steamId),
		]);
		const maps = new Map<string, BookMission[]>();
		const add = (map: string, mission: BookMission) =>
			maps.set(map, [...(maps.get(map) ?? []), mission]);
		for (const mission of records.values()) {
			const { id, map, name, tier, waves } = mission;
			const extra = extraOf(mission);
			const own = mine.get(id);
			if (own || !extra) {
				add(map, {
					...(extra ? { extra } : {}),
					...(own ? { mine: own } : {}),
					id,
					name,
					tier,
					waves,
				});
			}
		}
		// First played a moment ago, so it is not in the kept list yet.
		for (const [id, saved] of savedAs) {
			if (!records.has(id)) {
				// biome-ignore lint/performance/noAwaitInLoops: the names are in memory
				const { name } = await missionNamed(saved);
				add(mapKey(saved.map), {
					extra: "other",
					id,
					mine: mine.get(id),
					name,
					tier: "other",
					waves: null,
				});
			}
		}
		const names = [...new Set([...maps.keys(), ...chests])].sort((a, b) =>
			a.localeCompare(b)
		);
		const book = names.map((map) =>
			toMap(map, maps.get(map) ?? [], chests.has(map))
		);
		return {
			extraFinished: book
				.flatMap(({ missions }) => missions)
				.filter(({ extra, mine: own }) => extra && own?.finished).length,
			maps: book,
			totals: bookTotals(book),
		};
	});
