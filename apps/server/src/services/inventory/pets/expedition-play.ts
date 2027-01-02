// Playing on the map the pets visit brings them home sooner (#6995): each minute
// on one of our servers takes a minute off the trip, up to half of it. A job
// counts once a minute who is on the map. The change of the trip itself decides
// what counts, in one step: a minute counts once however often it is reported,
// never more than half of the trip, and never for one that is back or collected.
// What the trip pays was worked out when they left and stays the same.
import {
	EXPEDITION_PLAY_MAX_PCT,
	expeditionPlace,
	placeMap,
} from "@hype/contracts/pets/expeditions";
import { PetExpeditionModel } from "@hype/db";

import { liveRows } from "../../servers/live-state/read";
import { countingServers, stadiumMap } from "./stadium-maps";

const MINUTE_MS = 60_000;

/** SteamID64s by the name of the map without its version. */
type PlayersOnMaps = ReadonlyMap<string, readonly string[]>;

/** Who plays on our servers now. Someone who is AFK does not play. */
export async function playersOnMaps(now: Date): Promise<PlayersOnMaps> {
	const rows = await liveRows(now);
	const serverIds = rows.map(({ serverId }) => serverId);
	const counted = await countingServers({ _id: { $in: serverIds } });
	const counting = new Set(counted.map(String));
	const players = new Map<string, string[]>();
	for (const { map, playerList, serverId } of rows) {
		if (counting.has(String(serverId))) {
			const key = stadiumMap(map);
			const here = playerList
				.filter(({ afk, steamId }) => steamId && !afk)
				.map(({ steamId }) => steamId);
			players.set(key, [...(players.get(key) ?? []), ...here]);
		}
	}
	return players;
}

/** Take the minute `now` is in off the trips of these players. */
export async function countPlay(
	players: PlayersOnMaps,
	now: Date
): Promise<number> {
	const minute = new Date(Math.floor(now.getTime() / MINUTE_MS) * MINUTE_MS);
	const out = { returnsAt: { $gt: now }, state: "away" as const };
	const places = await PetExpeditionModel.distinct("place", out);
	const played = { $ifNull: ["$playedMinutes", 0] };
	const most = {
		$multiply: ["$hours", (60 * EXPEDITION_PLAY_MAX_PCT) / 100],
	};
	const counted = await Promise.all(
		places.map(async (place) => {
			const here = players.get(stadiumMap(placeMap(expeditionPlace(place))));
			if (!here?.length) {
				return 0;
			}
			const { modifiedCount } = await PetExpeditionModel.updateMany(
				{
					...out,
					$expr: { $lt: [played, most] },
					$or: [{ playedAt: null }, { playedAt: { $lt: minute } }],
					place,
					steamId: { $in: here },
				},
				[
					{
						$set: {
							dueAt: { $ifNull: ["$dueAt", "$returnsAt"] },
							playedAt: minute,
							playedMinutes: { $add: [played, 1] },
						},
					},
					{
						$set: {
							returnsAt: {
								$subtract: [
									"$dueAt",
									{ $multiply: ["$playedMinutes", MINUTE_MS] },
								],
							},
						},
					},
				],
				{ updatePipeline: true }
			);
			return modifiedCount;
		})
	);
	return counted.reduce((sum, count) => sum + count, 0);
}
