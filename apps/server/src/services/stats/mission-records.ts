// Which MvM missions have records (#1443): every mission of the servers'
// lists, and every other one that was played, with its best ranked times. The
// runs of one mission: ./mission-times.
//
// The recorder (services/game/presentation-gamemodes/mvm.ts) decides which
// runs are ranked and says so in `unranked`: "" is a ranked run, a word is the
// reason it is not (cheats, skipped, admin, cash, settings, late). A row
// without the field is older than those rules. x1000 is a difficulty of its
// own, with its own records; so are runs with the extended upgrades (#1640).
// A run with cheats or staff commands also has the reason in `invalid` (#1831).
import { nameWord, playedMapName } from "@hype/contracts/map-names";
import { MISSION_TIER_WORDS } from "@hype/contracts/mission-difficulty";
import {
	type MissionBestStars,
	type MissionBestTimes,
	type MissionTimeGroup,
	type MissionTimeMap,
	type MissionTimeMission,
	type MissionTimesList,
	missionTimeGroup,
} from "@hype/contracts/mission-times";
import { bareMap } from "@hype/contracts/server-rotation";
import { MISSION_TIERS } from "@hype/contracts/staff-map-pools";
import { missionKey } from "@hype/contracts/staff-mission-pools";
import { NovusMissionCompletionModel, NovusWaveModel } from "@hype/db";
import { MVM_CHALLENGE_PACKS } from "@hype/game-contract";

import { shortMissions } from "../game/presentation-gamemodes/mvm-short-missions";
import { missionNow } from "../servers/map-pools/renames";
import { allMissions, unusedMissions } from "../servers/mission-pools/lookup";
import { cached, STALE_MS } from "./cache";
import { rowsOnVersion } from "./mission-versions";
import { STOCK_WAVES } from "./stock-waves";

/** The recorder's own limit: a run at it was cut to it (contract `durationSec`). */
const MAX_SECONDS = 43_200;
/** Mission and difficulty pairs read. */
const MAX_PAIRS = 5000;
const RECORDS_CACHE_MS = 60_000;
const CATALOGUE_CACHE_MS = 5 * 60_000;
const OLDER_CACHE_MS = 10 * 60_000;

/**
 * A ranked row with a real time: not unknown (-1), not cut to the limit. The
 * game is an expression, which no index serves: the plan could else read the
 * index of the games, with the unranked rows, and not the mission's own.
 */
export const RANKED = {
	$expr: { $eq: [{ $type: "$sessionId" }, "objectId"] },
	time: { $gt: 0, $lt: MAX_SECONDS },
	unranked: "",
	x1000: { $type: "bool" },
} as const;

/** A row with a real time from before the rules. It has no rank. */
export const OLDER = {
	$expr: RANKED.$expr,
	extendedUpgrades: { $ne: true },
	time: RANKED.time,
	unranked: { $exists: false },
} as const;

/** A row of a run with a reason to have no rank. */
const UNRANKED = { $expr: RANKED.$expr, unranked: { $gt: "" } } as const;

/** A row of a run that does not count at all; `invalid` says why. */
export const INVALID = {
	$expr: RANKED.$expr,
	invalid: { $type: "string" },
	time: RANKED.time,
	unranked: { $gt: "" },
	x1000: RANKED.x1000,
} as const;

/** A mission as the recorder saved it (its map in any case, its old name). */
export interface SavedAs {
	map: string;
	popfile: string;
}

/** What a board shows of a mission. */
export interface Choice {
	/** Runs with the extended upgrades, or the ones without. */
	extended: boolean;
	/** The runs that do not count are asked for too. */
	invalid: boolean;
	/** Every way the mission's rows name it. */
	savedAs: SavedAs[];
	/** Runs and waves of this time only. */
	span: { $gte: Date; $lt: Date } | null;
	team: number | null;
	/** Runs on this version only, "x1000:2" (./mission-versions). */
	version: string | null;
	x1000: boolean;
}

/** The rows of a mission, by every name it was saved under. */
export const missionIn = (savedAs: readonly SavedAs[]) =>
	savedAs.map(({ map, popfile }) => ({ map, popfile }));

/** The ranked rows of a choice, of any time. */
export const rowsOf = ({
	extended,
	savedAs,
	team,
	version,
	x1000,
}: Choice) => ({
	...RANKED,
	$or: missionIn(savedAs),
	extendedUpgrades: extended || { $ne: true },
	x1000,
	...rowsOnVersion(version),
	...(team === null ? {} : { teamSize: team }),
});

/** What was played of a mission. */
export interface Played {
	/** The best time of each group with a ranked run. */
	best: Partial<MissionBestTimes>;
	/** The groups whose best time is known to the millisecond (#1832). */
	exact: MissionTimeGroup["best"][];
	map: string;
	runs: number;
	/** Every way its rows name it. */
	savedAs: SavedAs[];
	/** The most stars of a ranked run of each group that was saved with them. */
	stars: MissionBestStars;
	/** Team sizes with a ranked run, by group. */
	teams: Partial<Record<MissionTimeGroup["best"], number[]>>;
	waves: number;
}

/* ---------------------------------- names --------------------------------- */

const POP_FILE = /\.pop$/i;
export const mapKey = (map: string) => bareMap(map).toLowerCase();

/**
 * The id of a mission: its popfile name as it is now, lower case. A map's own
 * mission is saved without a popfile and is named like the map.
 */
export const missionId = ({ map, popfile }: SavedAs): string =>
	missionNow(popfile.replace(POP_FILE, "") || mapKey(map)).toLowerCase();

const EPISODES: readonly { maps: readonly string[]; name: string }[] =
	Object.values(MVM_CHALLENGE_PACKS.ma.missions);
const OWN_MISSION = /_default$/;

/** A Machine Attacks episode's own mission is only called "Default". */
const episodeName = (map: string, id: string): string | undefined =>
	OWN_MISSION.test(id)
		? EPISODES.find(({ maps }) => maps.some((own) => map.startsWith(own)))?.name
		: undefined;

/**
 * A map's own mission has no name but "Default", or the one of its map's file:
 * it is called like the map.
 */
const OWN_NAME = /^default$/i;

/** A name of the servers' lists, as a title: "Symphony of Space Machines". */
const listedName = (map: string, label: string): string =>
	OWN_NAME.test(label.trim())
		? playedMapName(map)
		: label
				.split(" ")
				.map((word, i) => nameWord(word, i === 0))
				.join(" ");

/** A name for a mission no list knows, from its popfile. */
export function nameFromFile(map: string, id: string): string {
	if (id === map) {
		return playedMapName(map);
	}
	const rest = id.startsWith(`${map}_`) ? id.slice(map.length + 1) : id;
	const words = rest.split("_").filter(Boolean);
	const own =
		words.length > 1 && MISSION_TIER_WORDS.has(words[0] ?? "")
			? words.slice(1)
			: words;
	return listedName(map, own.join(" "));
}

/* ---------------------------------- reads --------------------------------- */

interface Listed
	extends Pick<MissionTimeMission, "id" | "map" | "name" | "tier" | "waves"> {
	/** No server plays it: it has a name here, and records once it was played. */
	unused: boolean;
}

/** Every mission of the servers' lists by id. */
export const catalogue = (): Promise<Map<string, Listed>> =>
	cached(
		"mission-times:catalogue",
		CATALOGUE_CACHE_MS,
		async () => {
			const out = new Map<string, Listed>();
			const missions = await allMissions();
			const unused = await unusedMissions(missions);
			for (const { label, map: file, name, tier, waves } of missions) {
				const id = missionNow(name).toLowerCase();
				const map = mapKey(file);
				if (!out.has(id)) {
					out.set(id, {
						id,
						map,
						name: episodeName(map, id) ?? listedName(map, label),
						tier,
						unused: unused.has(missionKey(name)),
						waves: waves || (STOCK_WAVES.get(id) ?? null),
					});
				}
			}
			return out;
		},
		STALE_MS
	);

/** What the pages call a mission that was just played, and its id there. */
export async function missionNamed(
	saved: SavedAs
): Promise<{ id: string; name: string }> {
	const id = missionId(saved);
	const known = (await catalogue()).get(id);
	return { id, name: known?.name ?? nameFromFile(mapKey(saved.map), id) };
}

/**
 * What the pages call the mission a server has on. The server cuts the map from
 * the popfile's name ("adv_ambush" on mvm_decoy), so the lists are asked for the
 * whole name first. Lists that cannot be read never take the server list down.
 */
export async function liveMissionNames(): Promise<
	(map: string, mission: string) => string
> {
	const listed = await catalogue().catch(() => new Map<string, Listed>());
	return (map, mission) => {
		if (mission === "") {
			return "";
		}
		const own = mapKey(map);
		const id = missionId({ map, popfile: mission });
		const known =
			listed.get(missionId({ map, popfile: `${own}_${mission}` })) ??
			listed.get(id);
		return known?.name ?? nameFromFile(own, id);
	};
}

interface RunsRow {
	_id: SavedAs & { extended: boolean; x1000: boolean };
	/** The best of the times known to the millisecond. */
	exact: number | null;
	runs: number;
	seconds: number;
	/** null when no run was saved with stars. */
	stars: unknown;
	teams: unknown[];
	waves: unknown;
}

/** Best time, runs and team sizes of each mission and group. */
const readRuns = () =>
	NovusMissionCompletionModel.aggregate<RunsRow>([
		{ $match: { ...RANKED, map: { $gt: "" } } },
		// One row per player of a run: the run first.
		{
			$group: {
				_id: "$sessionId",
				exact: { $first: { $cond: ["$exact", "$time", null] } },
				extended: { $first: { $eq: ["$extendedUpgrades", true] } },
				map: { $first: "$map" },
				popfile: { $first: "$popfile" },
				seconds: { $first: "$time" },
				stars: { $max: "$stars" },
				team: { $first: "$teamSize" },
				waves: { $first: "$waves" },
				x1000: { $first: "$x1000" },
			},
		},
		{
			$group: {
				_id: {
					extended: "$extended",
					map: "$map",
					popfile: "$popfile",
					x1000: "$x1000",
				},
				exact: { $min: "$exact" },
				runs: { $sum: 1 },
				seconds: { $min: "$seconds" },
				stars: { $max: "$stars" },
				teams: { $addToSet: "$team" },
				waves: { $max: "$waves" },
			},
		},
		{ $limit: MAX_PAIRS },
	]);

/** Most runs first, then by map: always the same one of a mission's maps. */
const byRuns = (a: RunsRow, b: RunsRow) =>
	b.runs - a.runs || a._id.map.localeCompare(b._id.map);

/** Missions with a won wave: one nobody finished has wave records already. */
const readWaveMissions = () =>
	NovusWaveModel.aggregate<{ _id: SavedAs }>([
		{ $match: { ...RANKED, map: { $gt: "" }, success: true } },
		{ $group: { _id: { map: "$map", popfile: "$popfile" } } },
		{ $limit: MAX_PAIRS },
	]);

/** Missions with a run that has no rank are listed too. */
const readOlderMissions = (): Promise<SavedAs[]> =>
	cached(
		"mission-times:older",
		OLDER_CACHE_MS,
		async () => {
			const rows = await NovusMissionCompletionModel.aggregate<{
				_id: SavedAs;
			}>([
				{
					$match: {
						$or: [
							{ ...OLDER, map: { $gt: "" } },
							{ ...UNRANKED, map: { $gt: "" } },
						],
					},
				},
				{ $group: { _id: { map: "$map", popfile: "$popfile" } } },
				{ $limit: MAX_PAIRS },
			]);
			return rows.map((row) => row._id);
		},
		STALE_MS
	);

const isNumber = (value: unknown): value is number => typeof value === "number";

/** What was played of every mission, by id. */
export const playedMissions = (): Promise<Map<string, Played>> =>
	cached(
		"mission-times:played",
		RECORDS_CACHE_MS,
		async () => {
			const [runs, waves, older] = await Promise.all([
				readRuns(),
				readWaveMissions(),
				readOlderMissions(),
			]);
			const out = new Map<string, Played>();
			const played = ({ map, popfile }: SavedAs): Played => {
				const id = missionId({ map, popfile });
				const found = out.get(id) ?? {
					best: {},
					exact: [],
					map: mapKey(map),
					runs: 0,
					savedAs: [],
					stars: {},
					teams: {},
					waves: 0,
				};
				out.set(id, found);
				if (
					!found.savedAs.some((s) => s.map === map && s.popfile === popfile)
				) {
					found.savedAs.push({ map, popfile });
				}
				return found;
			};
			for (const row of runs.toSorted(byRuns)) {
				const mission = played(row._id);
				mission.runs += row.runs;
				mission.waves = Math.max(
					mission.waves,
					isNumber(row.waves) ? row.waves : 0
				);
				const { best } = missionTimeGroup(row._id.x1000, row._id.extended);
				// A mission saved under two names has two rows.
				if (row.seconds < (mission.best[best] ?? Number.POSITIVE_INFINITY)) {
					mission.best[best] = row.seconds;
					mission.exact = mission.exact.filter((group) => group !== best);
					if (row.exact === row.seconds) {
						mission.exact.push(best);
					}
				}
				if (isNumber(row.stars)) {
					mission.stars[best] = Math.max(mission.stars[best] ?? 0, row.stars);
				}
				mission.teams[best] = [
					...new Set([
						...(mission.teams[best] ?? []),
						...row.teams.filter(isNumber),
					]),
				].sort((a, b) => a - b);
			}
			for (const mission of [...waves.map((row) => row._id), ...older]) {
				played(mission);
			}
			return out;
		},
		STALE_MS
	);

/** The missions that are too short for rewards (#1993), by id. */
const tooShortMissions = (): Promise<Set<string>> =>
	cached("mission-times:short", RECORDS_CACHE_MS, shortMissions, STALE_MS);

/** Every mission with its best times, by id. */
export async function missionRecords(): Promise<
	Map<string, MissionTimeMission>
> {
	const [listed, played, short] = await Promise.all([
		catalogue(),
		playedMissions(),
		tooShortMissions(),
	]);
	const out = new Map<string, MissionTimeMission>();
	for (const id of new Set([...played.keys(), ...listed.keys()])) {
		const known = listed.get(id);
		const runs = played.get(id);
		if (known?.unused && !runs) {
			continue;
		}
		const map = known?.map ?? runs?.map ?? "";
		out.set(id, {
			bestSeconds: null,
			exact: runs?.exact ?? [],
			extendedBestSeconds: null,
			extendedX1000BestSeconds: null,
			id,
			map,
			name: known?.name ?? episodeName(map, id) ?? nameFromFile(map, id),
			runs: runs?.runs ?? 0,
			tier: known?.tier ?? "other",
			waves: known?.waves ?? (runs?.waves || null),
			x1000BestSeconds: null,
			...runs?.best,
			...(runs && Object.keys(runs.stars).length > 0
				? { stars: runs.stars }
				: {}),
			...(short.has(id) ? { tooShort: true } : {}),
			...(known?.unused ? { unused: true } : {}),
		});
	}
	return out;
}

/* ---------------------------------- lists --------------------------------- */

const byTier = (a: MissionTimeMission, b: MissionTimeMission) =>
	Number(b.runs > 0) - Number(a.runs > 0) ||
	MISSION_TIERS.indexOf(a.tier) - MISSION_TIERS.indexOf(b.tier) ||
	a.name.localeCompare(b.name);

/** A map's missions: those with times first, then easiest first. */
export const missionsOfMap = (
	records: ReadonlyMap<string, MissionTimeMission>,
	map: string
): MissionTimeMission[] =>
	[...records.values()]
		.filter((mission) => mission.map === mapKey(map))
		.sort(byTier);

function mapsOf(missions: Iterable<MissionTimeMission>): MissionTimeMap[] {
	const maps = new Map<string, MissionTimeMap>();
	for (const { map, runs } of missions) {
		const row = maps.get(map) ?? { map, missions: 0, timed: 0 };
		row.missions += 1;
		row.timed += runs > 0 ? 1 : 0;
		maps.set(map, row);
	}
	return [...maps.values()].sort(
		(a, b) => b.timed - a.timed || a.map.localeCompare(b.map)
	);
}

/** The missions of a map, or every mission with a ranked time. */
export async function missionTimesList(
	map?: string
): Promise<MissionTimesList> {
	const records = await missionRecords();
	return {
		items: map
			? missionsOfMap(records, map)
			: [...records.values()]
					.filter((mission) => mission.runs > 0)
					.sort((a, b) => b.runs - a.runs || a.id.localeCompare(b.id)),
		map: map ? mapKey(map) : null,
		maps: mapsOf(records.values()),
	};
}
