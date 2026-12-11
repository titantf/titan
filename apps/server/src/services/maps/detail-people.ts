// The people of a map's page (GET /api/maps/:name): the players with the
// most time on it in the last 30 days (map_player_days, kept from the game
// plugin's events) and the map's records (map_records), with each player's
// titan name and avatar when they have a profile.
import type { MapDetail } from "@hype/contracts/maps";
import { MapPlayerDayModel } from "@hype/db";
import type { ProfileCard } from "../core/user-cards";
import { loadProfileCards } from "../core/user-cards";
import { dayKey, lastDays, mapKey, RECENT_DAYS } from "./keys";
import type { MapRecordRow } from "./records";
import { readRecords } from "./records";

/** Rows of the "Top players" panel. */
export const MAP_TOP_PLAYERS = 10;

type TopPlayer = MapDetail["topPlayers"][number];
type PlayerCard = Pick<TopPlayer, "avatarUrl" | "name" | "steamId">;

/** Counters of one player over the window. */
export interface PlayerSums {
	kills: number;
	rounds: number;
	seconds: number;
	steamId: string;
	wins: number;
}

/** A player as the page names them: profile name and avatar, else blank. */
export function playerCard(
	steamId: string,
	cards: ReadonlyMap<string, Pick<ProfileCard, "avatar" | "name">>
): PlayerCard {
	const card = cards.get(steamId);
	return {
		avatarUrl: card?.avatar || null,
		name: card?.name ?? "",
		steamId,
	};
}

/** Top player rows in the order given. */
export function topPlayerRows(
	sums: readonly PlayerSums[],
	cards: ReadonlyMap<string, Pick<ProfileCard, "avatar" | "name">>
): TopPlayer[] {
	return sums.map((s) => ({
		...playerCard(s.steamId, cards),
		kills: s.kills,
		rounds: s.rounds,
		secondsPlayed: s.seconds,
		wins: s.wins,
	}));
}

/** Records as served; team records (round times) have no player. */
export function recordRows(
	rows: readonly MapRecordRow[],
	cards: ReadonlyMap<string, Pick<ProfileCard, "avatar" | "name">>
): MapDetail["records"] {
	return rows.map((r) => ({
		at: r.at.toISOString(),
		kind: r.kind,
		player: r.steamId ? playerCard(r.steamId, cards) : null,
		value: r.value,
	}));
}

/** Most recorded seconds on the map since `fromDay`, then kills. */
function topSums(key: string, fromDay: string): Promise<PlayerSums[]> {
	return MapPlayerDayModel.aggregate<PlayerSums>([
		{ $match: { day: { $gte: fromDay }, mapName: key } },
		{
			$group: {
				_id: "$steamId",
				kills: { $sum: "$kills" },
				rounds: { $sum: "$rounds" },
				seconds: { $sum: "$seconds" },
				wins: { $sum: "$wins" },
			},
		},
		{ $match: { seconds: { $gt: 0 } } },
		{ $sort: { seconds: -1, kills: -1, _id: 1 } },
		{ $limit: MAP_TOP_PLAYERS },
		{
			$project: {
				_id: 0,
				kills: 1,
				rounds: 1,
				seconds: 1,
				steamId: "$_id",
				wins: 1,
			},
		},
	]);
}

/** Top players of the last 30 days and the records of the map `name`. */
export async function loadPeople(
	name: string,
	now: Date
): Promise<Pick<MapDetail, "records" | "topPlayers">> {
	const key = mapKey(name);
	const fromDay = lastDays(RECENT_DAYS, now)[0] ?? dayKey(now);
	const [top, records] = await Promise.all([
		topSums(key, fromDay),
		readRecords(key),
	]);
	const cards = await loadProfileCards(
		[...top.map((t) => t.steamId), ...records.map((r) => r.steamId)],
		{ by: "steamId" }
	);
	return {
		records: recordRows(records, cards),
		topPlayers: topPlayerRows(top, cards),
	};
}
