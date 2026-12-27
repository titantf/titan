// The finished MvM runs, newest first, to search and pick from (#1893). Read
// only, from the recorder's rows (`novus_mission_completions`: one per player).
import { playedMapName } from "@hype/contracts/map-names";
import { shownTier } from "@hype/contracts/mission-difficulty";
import {
	type MissionClass,
	type MissionRunList,
	type MissionRunMode,
	missionClassCode,
} from "@hype/contracts/mission-runs";
import { hasAllWords, searchWords } from "@hype/contracts/search-words";
import { bareMap } from "@hype/contracts/server-rotation";
import type { MissionTier } from "@hype/contracts/staff-map-pools";
import type { PlayerRef } from "@hype/contracts/stats";
import { mongoose, NovusMissionCompletionModel, ProfileModel } from "@hype/db";

import {
	FOLDED,
	foldedPrefix,
	orWhenSlow,
	SEARCH_MAX_TIME_MS,
} from "../core/text-search";
import { socialForbidden } from "../social/errors";
import { cached } from "./cache";
import { missionIn } from "./mission-records";
import {
	missionOfRun,
	type RunMission,
	rewardsOf,
	runItem,
	runMissions,
	runRows,
	WITH_PAGE,
} from "./mission-run-item";
import { playedServers, runServers } from "./mission-servers";
import { playerCards } from "./mission-times";
import { boardPlaces, type PlayerRuns, playerRuns } from "./player-runs";

type Id = mongoose.Types.ObjectId;

/** Runs on a page. */
export const MISSION_RUN_ROWS = 25;
/** The newest completion rows read (one per player of a run). */
const MAX_ROWS = 5000;
/** Players a search can mean. */
const MAX_PLAYERS = 200;
const LIST_CACHE_MS = 60_000;

const STEAM_ID = /^7656119\d{10}$/;

export interface RunsWanted {
	/**
	 * With `player`: only their fastest ranked run of each mission and mode.
	 */
	best?: boolean;
	class?: MissionClass;
	/** Runs that do not count too. */
	invalid?: boolean;
	map?: string;
	mode?: MissionRunMode;
	page?: number;
	/** The SteamID64 of one player: their runs only. */
	player?: string;
	/** A player, a map or a mission. */
	q?: string;
	/** A server's id. */
	server?: string;
	tier?: MissionTier;
}

/** Private profiles (Settings, Privacy). */
const PRIVATE = { "settings.privateProfile": true } as const;

const isPrivate = async (steamId: string): Promise<boolean> =>
	(await ProfileModel.exists({ ...PRIVATE, steamId })) !== null;

/**
 * For the public list, which never knows who asks: the runs of one player are
 * a part of their profile, so a private one is a 403. In the runs of everybody
 * they are named, as on every board. Their own page reads
 * GET /api/social/profiles/:steamId/missions/runs.
 */
export async function assertPublicRuns(steamId: string): Promise<void> {
	if (await isPrivate(steamId)) {
		throw socialForbidden("This profile is private.");
	}
}

/**
 * Players whose name starts with the words, or the one with this SteamID.
 * Without private profiles: a search for one would list their runs.
 */
async function playersNamed(q: string): Promise<string[]> {
	if (STEAM_ID.test(q)) {
		return (await isPrivate(q)) ? [] : [q];
	}
	const found = await orWhenSlow(
		() =>
			ProfileModel.find({ name: foldedPrefix(q), $nor: [PRIVATE] })
				.collation(FOLDED)
				.select("steamId")
				.sort({ score: -1 })
				.limit(MAX_PLAYERS)
				.maxTimeMS(SEARCH_MAX_TIME_MS)
				.lean<{ steamId: string }[]>()
				.exec(),
		() => []
	);
	return found.map((profile) => profile.steamId);
}

/** What nobody types, or types in another way: "Doe's", "Mann-euvers". */
const MARKS = /['’-]/g;

/** Text to search in or for; a map's `_` counts as a space. */
const plain = (text: string) => text.replaceAll("_", " ").replace(MARKS, "");

/**
 * Whether every word is in what the pages call the mission and its map, or in
 * the names of their files: "coal town" and "coaltown" are the same map.
 */
function isNamed({ mission }: RunMission, words: readonly string[]): boolean {
	const { id, map, name } = mission;
	return (
		words.length > 0 &&
		hasAllWords(plain([name, playedMapName(map), map, id].join(" ")), words)
	);
}

/** What the rows of the wanted runs have; `null` when there can be none. */
async function matchOf(
	{
		best,
		class: tfClass,
		invalid,
		map,
		mode,
		player,
		q,
		server,
		tier,
	}: RunsWanted,
	own: PlayerRuns | null
): Promise<Record<string, unknown> | null> {
	const missions = [...(await runMissions()).values()];
	const either: { $or: object[] }[] = [];
	if (map || tier) {
		const picked = missions.filter(
			({ mission }) =>
				(!map || mission.map === bareMap(map).toLowerCase()) &&
				(!tier || shownTier(mission) === tier)
		);
		either.push({ $or: missionIn(picked.flatMap((m) => m.savedAs)) });
	}
	if (q) {
		const steamIds = await playersNamed(q);
		const words = searchWords(plain(q));
		const found = missions.filter((mission) => isNamed(mission, words));
		either.push({
			$or: [
				...missionIn(found.flatMap((mission) => mission.savedAs)),
				...(steamIds.length > 0 ? [{ steamId: { $in: steamIds } }] : []),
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
		...(tfClass ? { classes: missionClassCode(tfClass) } : {}),
		...(player ? { steamId: player } : {}),
		...(best && own ? { sessionId: { $in: own.best } } : {}),
	};
}

/** The games of the wanted runs, newest first. */
async function gamesOf(
	wanted: RunsWanted,
	own: PlayerRuns | null
): Promise<Id[]> {
	const match = await matchOf(wanted, own);
	if (!match) {
		return [];
	}
	const rows = await NovusMissionCompletionModel.find(match, {
		_id: 0,
		sessionId: 1,
	})
		.sort({ completedAt: -1 })
		.limit(MAX_ROWS)
		.lean<{ sessionId: Id }[]>();
	return [
		...new Map(
			rows.map((row) => [String(row.sessionId), row.sessionId])
		).values(),
	];
}

async function readPage(
	wanted: RunsWanted,
	own: PlayerRuns | null,
	decorate: (players: PlayerRef[]) => Promise<unknown>
): Promise<Omit<MissionRunList, "maps" | "servers">> {
	const [games, servers, places] = await Promise.all([
		gamesOf(wanted, own),
		runServers(),
		boardPlaces(),
	]);
	const personalBests = new Set(own?.best.map(String));
	const pages = Math.max(1, Math.ceil(games.length / MISSION_RUN_ROWS));
	const page = Math.min(wanted.page ?? 1, pages);
	const runs = await runRows(
		games.slice((page - 1) * MISSION_RUN_ROWS, page * MISSION_RUN_ROWS)
	);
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
			const rank = places.get(run.id);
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
		pages,
		total: games.length,
	};
}

/**
 * The newest finished runs that fit. A player and a class together are that
 * player with that class. A page after the last one is the last one. The maps
 * and servers to pick have a run that the list can show: one that does not count
 * only with `invalid`. With `player` the maps are the ones of their runs.
 */
export async function missionRunList(
	wanted: RunsWanted,
	decorate: (players: PlayerRef[]) => Promise<unknown>
): Promise<MissionRunList> {
	const { best, class: tfClass, invalid, map, mode, page } = wanted;
	const { player, q, server, tier } = wanted;
	const own = player ? await playerRuns(player) : null;
	const key = [
		best,
		tfClass,
		invalid,
		map,
		mode,
		page ?? 1,
		player,
		q,
		server,
		tier,
	];
	const [list, missions, servers] = await Promise.all([
		cached(`mission-runs:list:${JSON.stringify(key)}`, LIST_CACHE_MS, () =>
			readPage(wanted, own, decorate)
		),
		runMissions(),
		playedServers(invalid),
	]);
	const everyMap = () => [
		...new Set(
			[...missions.values()].flatMap(({ counts, mission }) =>
				counts || invalid ? [mission.map] : []
			)
		),
	];
	const ownMaps = invalid ? own?.mapsOfAll : own?.maps;
	return { ...list, maps: (ownMaps ?? everyMap()).toSorted(), servers };
}
