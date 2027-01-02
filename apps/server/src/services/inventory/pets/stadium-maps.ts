// Which maps have a stadium (#3613), and which of them a player is on now.
import { playedMapName } from "@hype/contracts/map-names";
import { splitMapVersion } from "@hype/contracts/maps-versions";
import { bareMap } from "@hype/contracts/server-rotation-rules";
import { GamePresenceModel, GameServerModel, type mongoose } from "@hype/db";

import { playPaysNothing } from "../../game/core/idle-server";
import { liveRows, ownSteamIds } from "../../servers/live-state/read";
import { loadLive } from "../../servers/live-state/store";
import { loadRotations } from "../../servers/rotations";

type ObjectId = mongoose.Types.ObjectId;

/** One stadium for every version of a map: "pl_swiftwater_final1" is "pl_swiftwater". */
export const stadiumMap = (map: string): string =>
	splitMapVersion(bareMap(map)).base;

/** Every map in the rotation of one of our servers, with its name there. */
export async function rotationMaps(): Promise<Map<string, string>> {
	const rotations = await loadRotations();
	return new Map(
		[...rotations.values()]
			.flatMap(({ groups }) => groups)
			.flatMap(({ maps }) => maps)
			.map((map) => [stadiumMap(map), map])
	);
}

/** The name of a map that players read. */
export const playedName = (
	rotation: ReadonlyMap<string, string>,
	map: string
): string => playedMapName(rotation.get(map) ?? map);

export const mapTitle = async (map: string): Promise<string> =>
	playedName(await rotationMaps(), map);

/** Players on each map now, by the name of its stadium. */
export async function playersByMap(now: Date): Promise<Map<string, number>> {
	const counts = new Map<string, number>();
	for (const { map, players } of await liveRows(now)) {
		const key = stadiumMap(map);
		counts.set(key, (counts.get(key) ?? 0) + players);
	}
	return counts;
}

/** Our own servers of these, or of a region, where play counts. */
export async function countingServers(
	which: { _id: { $in: ObjectId[] } } | { region: string }
): Promise<ObjectId[]> {
	const servers = await GameServerModel.find(
		{ ...which, enabled: true, trust: "official" },
		{ tags: 1 }
	).lean<{ _id: ObjectId; tags?: string[] }[]>();
	return servers
		.filter(({ tags }) => !playPaysNothing({ tags: tags ?? [] }))
		.map(({ _id }) => _id);
}

/**
 * The stadium of the map `steamId` plays on now, or null. The server itself
 * must say that they are there: an old session is not enough.
 */
export async function playersStadium(
	steamId: string,
	now: Date
): Promise<string | null> {
	const sessions = await GamePresenceModel.find(
		{ endedAt: null, steamId },
		{ serverId: 1 }
	)
		.sort({ startedAt: -1 })
		.limit(5)
		.lean<{ serverId: ObjectId }[]>();
	if (sessions.length === 0) {
		return null;
	}
	const servers = await countingServers({
		_id: { $in: sessions.map((s) => s.serverId) },
	});
	const live = await loadLive(servers);
	const on = [...live.values()].find((doc) =>
		ownSteamIds(doc, now).steamIds.includes(steamId)
	);
	return on?.map ? stadiumMap(on.map) : null;
}
