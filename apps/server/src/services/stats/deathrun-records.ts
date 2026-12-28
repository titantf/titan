// The Deathrun records of the site (#4164): the best time of each runner on each
// map, one per weapon group and kind of run. What the game servers read and
// write is ../game/presentation-gamemodes/deathrun.ts.
import type {
	DeathrunGroup,
	DeathrunRecord,
	DeathrunRecordList,
	DeathrunRuns,
	DeathrunSort,
} from "@hype/contracts/deathrun";
import { playedMapName } from "@hype/contracts/map-names";
import { hasAllWords, searchWords } from "@hype/contracts/search-words";
import { bareMap } from "@hype/contracts/server-rotation";
import type { PlayerRef } from "@hype/contracts/stats";
import { GameDeathrunBestModel, mongoose } from "@hype/db";

import {
	deathrunRank,
	FASTEST_FIRST,
} from "../game/presentation-gamemodes/deathrun";
import { cached } from "./cache";
import { runServers } from "./mission-servers";
import { playerCards } from "./mission-times";
import { runnersNamed } from "./runner-search";

/** Times on a page. */
export const DEATHRUN_ROWS = 25;
const CACHE_MS = 60_000;

const NEWEST_FIRST: [string, 1 | -1][] = [
	["finishedAt", -1],
	["_id", -1],
];

export interface DeathrunWanted {
	group?: DeathrunGroup;
	map?: string;
	page?: number;
	/** The SteamID64 of one player: their times only. */
	player?: string;
	/** A player or a map. */
	q?: string;
	runs?: DeathrunRuns;
	/** A server's id. */
	server?: string;
	/** Without one: the fastest on one map, else the newest. */
	sort?: DeathrunSort;
}

interface Best {
	finishedAt: Date;
	finishes: number;
	free: boolean;
	group: DeathrunGroup;
	map: string;
	ms: number;
	serverId?: mongoose.Types.ObjectId | null;
	steamId: string;
}

/** The maps with a time, of one player when asked for. */
const playedMaps = (player?: string): Promise<string[]> =>
	cached(`deathrun:maps:${player ?? ""}`, CACHE_MS, async () =>
		(
			await GameDeathrunBestModel.distinct(
				"map",
				player ? { steamId: player } : {}
			)
		).toSorted()
	);

const playedServers = (): Promise<{ id: string; name: string }[]> =>
	cached("deathrun:servers", CACHE_MS, async () => {
		const [ids, servers] = await Promise.all([
			GameDeathrunBestModel.distinct("serverId", {
				serverId: { $type: "objectId" },
			}),
			runServers(),
		]);
		return ids
			.flatMap((id) => {
				const name = servers.get(String(id))?.name;
				return name ? [{ id: String(id), name }] : [];
			})
			.sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
	});

/** A map's `_` counts as a space. */
const mapWords = (map: string) =>
	`${playedMapName(map)} ${map} ${map.replaceAll("_", " ")}`;

async function matchOf({
	group,
	map,
	player,
	q,
	runs,
	server,
}: DeathrunWanted): Promise<Record<string, unknown>> {
	const words = searchWords(q);
	const found =
		q && words.length > 0
			? {
					$or: [
						{
							steamId: {
								$in: await runnersNamed(
									"deathrun",
									() => GameDeathrunBestModel.distinct("steamId"),
									q
								),
							},
						},
						{
							map: {
								$in: (await playedMaps()).filter((name) =>
									hasAllWords(mapWords(name), words)
								),
							},
						},
					],
				}
			: {};
	return {
		...found,
		...(group ? { group } : {}),
		...(map ? { map: bareMap(map).toLowerCase() } : {}),
		...(runs ? { free: runs === "free" } : {}),
		...(server ? { serverId: new mongoose.Types.ObjectId(server) } : {}),
		...(player ? { steamId: player } : {}),
	};
}

async function readPage(
	wanted: DeathrunWanted,
	decorate: (players: PlayerRef[]) => Promise<unknown>
): Promise<Omit<DeathrunRecordList, "maps" | "servers">> {
	const match = await matchOf(wanted);
	const [total, servers] = await Promise.all([
		GameDeathrunBestModel.countDocuments(match),
		runServers(),
	]);
	const pages = Math.max(1, Math.ceil(total / DEATHRUN_ROWS));
	const page = Math.min(wanted.page ?? 1, pages);
	const sort = wanted.sort ?? (wanted.map ? "fastest" : "newest");
	const rows = await GameDeathrunBestModel.find(match)
		.sort(sort === "fastest" ? FASTEST_FIRST : NEWEST_FIRST)
		.skip((page - 1) * DEATHRUN_ROWS)
		.limit(DEATHRUN_ROWS)
		.lean<Best[]>();
	const [cards, ranks] = await Promise.all([
		playerCards(new Set(rows.map(({ steamId }) => steamId))),
		Promise.all(
			rows.map(({ free, group, map, ms }) =>
				deathrunRank({ free, group, map }, ms)
			)
		),
	]);
	await decorate([...cards.values()]);
	return {
		items: rows.map(
			(row, index): DeathrunRecord => ({
				date: row.finishedAt.toISOString(),
				finishes: row.finishes,
				group: row.group,
				map: row.map,
				ms: row.ms,
				player: cards.get(row.steamId) ?? null,
				rank: ranks[index] ?? 1,
				runs: row.free ? "free" : "normal",
				server: servers.get(String(row.serverId)) ?? null,
				steamId: row.steamId,
			})
		),
		page,
		pages,
		total,
	};
}

/**
 * The best times that fit, with the maps and servers to pick from. A page after
 * the last one is the last one. Checks nobody's privacy: the route does.
 */
export async function deathrunRecords(
	wanted: DeathrunWanted,
	decorate: (players: PlayerRef[]) => Promise<unknown>
): Promise<DeathrunRecordList> {
	const { group, map, page, player, q, runs, server, sort } = wanted;
	const key = [group, map, page ?? 1, player, q, runs, server, sort];
	const [list, maps, servers] = await Promise.all([
		cached(`deathrun:list:${JSON.stringify(key)}`, CACHE_MS, () =>
			readPage(wanted, decorate)
		),
		playedMaps(player),
		playedServers(),
	]);
	return { ...list, maps, servers };
}
