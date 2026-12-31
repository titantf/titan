// The finished MvM runs, newest first, to search and pick from (#1893). Read
// only, from the recorder's rows (`novus_mission_completions`: one per player).
import { byText } from "@hype/contracts/list-options";
import { shownTier } from "@hype/contracts/mission-difficulty";
import {
	type MissionClass,
	type MissionRunList,
	type MissionRunMode,
	type MissionRunSort,
	missionClassCode,
} from "@hype/contracts/mission-runs";
import { bareMap } from "@hype/contracts/server-rotation";
import type { MissionTier } from "@hype/contracts/staff-map-pools";
import type { PlayerRef } from "@hype/contracts/stats";
import { mongoose, NovusMissionCompletionModel } from "@hype/db";

import { cached } from "./cache";
import { PLAYED } from "./mission-played";
import { missionId, missionIn } from "./mission-records";
import {
	missionOfRun,
	type RunMission,
	rewardsOf,
	runItem,
	runMissions,
	runRows,
	WITH_PAGE,
} from "./mission-run-item";
import { isMissionNamed, missionWords } from "./mission-search";
import { playedServers, runServers } from "./mission-servers";
import { playerCards } from "./mission-times";
import { boardPlaces, type PlayerRuns, playerRuns } from "./player-runs";
import { runnersNamed } from "./runner-search";

type Id = mongoose.Types.ObjectId;

/** Runs on a page. */
export const MISSION_RUN_ROWS = 25;
const LIST_CACHE_MS = 60_000;

export interface RunsWanted {
	/**
	 * With `player`: only their fastest ranked run of each mission and mode.
	 */
	best?: boolean;
	class?: MissionClass;
	/** Runs that do not count too. */
	invalid?: boolean;
	map?: string;
	/** A mission's id. */
	mission?: string;
	mode?: MissionRunMode;
	page?: number;
	/** The SteamID64 of one player: their runs only. */
	player?: string;
	/** A player, a map or a mission. */
	q?: string;
	/** A server's id. */
	server?: string;
	/** `fastest` only orders the runs of one mission; else newest first. */
	sort?: MissionRunSort;
	/** Players at the finish. */
	team?: number;
	tier?: MissionTier;
}

/** Players with a run that has a page whose name or SteamID a search has. */
const playersNamed = (q: string): Promise<string[]> =>
	runnersNamed(
		"mission-runs",
		() => NovusMissionCompletionModel.distinct("steamId", WITH_PAGE),
		q
	);

/**
 * Whether a mission is on the picked map and is the picked one. An old link has
 * the name from before a rename, as on the mission's own page.
 */
const isPicked = (
	{ mission }: RunMission,
	{ map, mission: id }: Pick<RunsWanted, "map" | "mission">
): boolean =>
	(!map || mission.map === bareMap(map).toLowerCase()) &&
	(!id || mission.id === missionId({ map: "", popfile: id }));

/** What the rows of the wanted runs have; `null` when there can be none. */
async function matchOf(
	{
		best,
		class: tfClass,
		invalid,
		map,
		mission: id,
		mode,
		player,
		q,
		server,
		team,
		tier,
	}: RunsWanted,
	own: PlayerRuns | null
): Promise<Record<string, unknown> | null> {
	const missions = [...(await runMissions()).values()];
	const either: { $or: object[] }[] = [];
	if (map || id || tier) {
		const picked = missions.filter(
			(one) =>
				isPicked(one, { map, mission: id }) &&
				(!tier || shownTier(one.mission) === tier)
		);
		either.push({ $or: missionIn(picked.map(({ saved }) => saved)) });
	}
	if (q) {
		const steamIds = await playersNamed(q);
		const words = missionWords(q);
		const found = missions.filter(({ mission }) =>
			isMissionNamed(mission, words)
		);
		either.push({
			$or: [
				...missionIn(found.map(({ saved }) => saved)),
				...(steamIds.length > 0
					? [{ ...PLAYED, steamId: { $in: steamIds } }]
					: []),
			],
		});
	}
	if (either.some(({ $or }) => $or.length === 0)) {
		return null;
	}
	return {
		...WITH_PAGE,
		...(either.length > 0 ? { $and: either } : {}),
		...(invalid ? {} : { invalid: null }),
		...(mode
			? {
					extendedUpgrades: mode.endsWith("extended") || { $ne: true },
					x1000: mode.startsWith("x1000") || { $ne: true },
				}
			: {}),
		...(server ? { serverId: new mongoose.Types.ObjectId(server) } : {}),
		...(team ? { teamSize: team } : {}),
		...(tfClass ? { classes: missionClassCode(tfClass) } : {}),
		...(player ? { ...PLAYED, steamId: player } : {}),
		...(best && own ? { sessionId: { $in: own.best } } : {}),
	};
}

/** Times of two missions say nothing about each other. */
const sortOf = ({ mission, sort }: RunsWanted): MissionRunSort =>
	sort && (sort !== "fastest" || mission) ? sort : "newest";

/**
 * Ranked runs, then the ones without a rank or from before the rules, then the
 * ones that do not count.
 */
const STANDING = {
	$cond: [
		{ $eq: [{ $type: "$invalid" }, "string"] },
		2,
		{ $cond: [{ $eq: ["$unranked", ""] }, 0, 1] },
	],
};

const ORDERS: Record<MissionRunSort, Record<string, 1 | -1>> = {
	// One that started late has only a part of the time: it beats no record.
	fastest: { standing: 1, time: 1, completedAt: 1 },
	newest: { completedAt: -1 },
	stars: { invalid: 1, stars: -1, completedAt: -1 },
};

const pagesOf = (total: number): number =>
	Math.max(1, Math.ceil(total / MISSION_RUN_ROWS));

/** One page of the wanted runs' games, in their order, and how many there are. */
async function gamesOn(
	page: number,
	match: Record<string, unknown>,
	sort: MissionRunSort
): Promise<{ games: Id[]; total: number }> {
	const order = ORDERS[sort];
	const [found] = await NovusMissionCompletionModel.aggregate<{
		games: { _id: Id }[];
		total: { runs: number }[];
	}>([
		// -1: nobody saved its time.
		{ $match: sort === "fastest" ? { ...match, time: { $gt: 0 } } : match },
		...(sort === "fastest" ? [{ $set: { standing: STANDING } }] : []),
		{ $sort: order },
		{
			$group: {
				_id: "$sessionId",
				...Object.fromEntries(
					Object.keys(order).map((field) => [field, { $first: `$${field}` }])
				),
			},
		},
		// The id last: two runs of one moment never change places between pages.
		{ $sort: { ...order, _id: -1 } },
		{
			$facet: {
				games: [
					{ $skip: (page - 1) * MISSION_RUN_ROWS },
					{ $limit: MISSION_RUN_ROWS },
					{ $project: { _id: 1 } },
				],
				total: [{ $count: "runs" }],
			},
		},
	]);
	return {
		games: found?.games.map(({ _id }) => _id) ?? [],
		total: found?.total[0]?.runs ?? 0,
	};
}

/** The games of the wanted page; of the last one when there are fewer. */
async function gamesOf(
	wanted: RunsWanted,
	own: PlayerRuns | null
): Promise<{ games: Id[]; page: number; total: number }> {
	const match = await matchOf(wanted, own);
	if (!match) {
		return { games: [], page: 1, total: 0 };
	}
	const sort = sortOf(wanted);
	const asked = wanted.page ?? 1;
	const found = await gamesOn(asked, match, sort);
	const last = pagesOf(found.total);
	return asked > last
		? { ...(await gamesOn(last, match, sort)), page: last }
		: { ...found, page: asked };
}

async function readPage(
	wanted: RunsWanted,
	own: PlayerRuns | null,
	decorate: (players: PlayerRef[]) => Promise<unknown>
): Promise<Omit<MissionRunList, "maps" | "missions" | "servers" | "teams">> {
	const [{ games, page, total }, servers, places] = await Promise.all([
		gamesOf(wanted, own),
		runServers(),
		boardPlaces(),
	]);
	const personalBests = new Set(own?.best.map(String));
	const runs = await runRows(games);
	const [cards, missions] = await Promise.all([
		playerCards(new Set(runs.flat().map((row) => row.steamId))),
		Promise.all(runs.map(([first]) => missionOfRun(first))),
	]);
	await decorate([...cards.values()]);
	return {
		items: runs.flatMap((rows, index) => {
			const mission = missions[index];
			if (!mission) {
				return [];
			}
			const run = runItem(rows, mission, servers);
			// A run that does not count for the player is no place of theirs.
			const away = rows.some(
				({ afk, steamId }) => afk === true && steamId === wanted.player
			);
			const rank = away ? undefined : places.get(run.id);
			const rewards =
				wanted.player && run.status === "ranked"
					? rewardsOf(rows).get(wanted.player)
					: undefined;
			return [
				{
					...run,
					...(rank === undefined ? {} : { rank }),
					...(personalBests.has(run.id) ? { personalBest: true as const } : {}),
					...(rewards ? { rewards } : {}),
					players: run.players.map((player) => ({
						...player,
						player: cards.get(player.steamId) ?? null,
					})),
				},
			];
		}),
		page,
		pages: pagesOf(total),
		total,
	};
}

/** The missions of the picked map; of the picked mission's map without one. */
function missionsToPick(
	shown: readonly RunMission[],
	{ map }: RunsWanted,
	picked: RunMission | undefined
): MissionRunList["missions"] {
	const file = map ? bareMap(map).toLowerCase() : picked?.mission.map;
	const missions = new Map(
		shown.flatMap(({ mission: { id, map: own, name } }) =>
			own === file ? [[id, { id, name }] as const] : []
		)
	);
	return [...missions.values()].sort(byText(({ name }) => name));
}

/**
 * The finished runs that fit, the newest first unless another order is asked
 * for. A player and a class together are that player with that class. A page after the last one is the last one. The maps
 * and servers to pick have a run that the list can show: one that does not count
 * only with `invalid`. With `player` the maps are the ones of their runs. The
 * missions to pick are the ones of the picked map, or of the picked mission's.
 */
export async function missionRunList(
	wanted: RunsWanted,
	decorate: (players: PlayerRef[]) => Promise<unknown>
): Promise<MissionRunList> {
	const { best, class: tfClass, invalid, map, mission, mode, page } = wanted;
	const { player, q, server, team, tier } = wanted;
	const own = player ? await playerRuns(player) : null;
	const key = [
		best,
		tfClass,
		invalid,
		map,
		mission,
		mode,
		page ?? 1,
		player,
		q,
		server,
		sortOf(wanted),
		team,
		tier,
	];
	const [list, missions, servers] = await Promise.all([
		cached(`mission-runs:list:${JSON.stringify(key)}`, LIST_CACHE_MS, () =>
			readPage(wanted, own, decorate)
		),
		runMissions(),
		playedServers(invalid),
	]);
	const shown = [...missions.values()].filter(
		({ counts }) => counts || invalid
	);
	const picked = shown.filter((one) => isPicked(one, wanted));
	const ownMaps = invalid ? own?.mapsOfAll : own?.maps;
	return {
		...list,
		maps: [...new Set(ownMaps ?? shown.map((one) => one.mission.map))].sort(),
		missions: missionsToPick(shown, wanted, mission ? picked[0] : undefined),
		servers,
		teams: [...new Set(picked.flatMap(({ teams }) => teams))].sort(
			(a, b) => a - b
		),
	};
}
