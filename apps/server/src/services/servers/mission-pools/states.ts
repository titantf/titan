// What titan knows about game servers that decides whether a mission plays
// there (titantf/titan#1488): the maps of the map pool, the template, and the
// server's last report about its missions (./game-read `recordMissionLoad`).
import type {
	ServerMission,
	ServerMissionLoad,
} from "@hype/contracts/staff-mission-pools";
import {
	MapPoolModel,
	MapPoolServerModel,
	type mongoose,
	ServerMissionLoadModel,
} from "@hype/db";

import { templatesByServer } from "../templates/lookup";
import { poolOf } from "../templates/resolve";
import { gameMissions } from "./game-read";
import type { MissionLayer } from "./resolve";

type Id = mongoose.Types.ObjectId;

/** The last report of a server, as stored. */
export interface MissionLoadDoc {
	at: Date;
	/** Of the list in use; null: none, it plays every installed mission. */
	hash: string | null;
	installedOff: number;
	map: string;
	missing: string[];
	missingCount: number;
	/** Lower case; left out until a map without a nav file played. */
	noNav?: string[];
	offered: number;
	playable: number;
	rafmod: boolean;
	serverId: Id;
}

export interface ServerState {
	/** Null until the server says something. */
	load: MissionLoadDoc | null;
	/** The maps of its map pool, lower case; null when it has no pool. */
	maps: string[] | null;
	templateId: string | null;
}

/** The state of each of these servers, by id. */
export async function serverStates(
	serverIds: readonly string[]
): Promise<Map<string, ServerState>> {
	const mine = { serverId: { $in: [...serverIds] } };
	const [templates, links, mapPools, loads] = await Promise.all([
		templatesByServer(),
		MapPoolServerModel.find(mine)
			.select("poolId serverId")
			.lean<{ poolId: Id | null; serverId: Id }[]>(),
		MapPoolModel.find()
			.select("maps.map")
			.lean<{ _id: Id; maps: { map: string }[] }[]>(),
		ServerMissionLoadModel.find(mine).lean<MissionLoadDoc[]>(),
	]);
	const linkOf = new Map(links.map((l) => [String(l.serverId), l.poolId]));
	const loadOf = new Map(loads.map((l) => [String(l.serverId), l]));
	const mapsOf = new Map(
		mapPools.map((pool) => [
			String(pool._id),
			[...new Set(pool.maps.map((entry) => entry.map.toLowerCase()))],
		])
	);
	return new Map(
		serverIds.map((id): [string, ServerState] => {
			const template = templates.get(id) ?? null;
			const mapPoolId = poolOf(linkOf.get(id), template);
			return [
				id,
				{
					load: loadOf.get(id) ?? null,
					maps: mapPoolId ? (mapsOf.get(String(mapPoolId)) ?? null) : null,
					templateId: template ? String(template._id) : null,
				},
			];
		})
	);
}

/** True when the server said it uses the list these pools give it now. */
export const usesList = (
	load: MissionLoadDoc | null,
	known: readonly ServerMission[],
	layers: readonly MissionLayer[],
	makers: ReadonlyMap<string, string>
): boolean =>
	Boolean(load?.hash) &&
	load?.hash === gameMissions(known, layers, makers).hash;

/** The report as staff read it. */
export const toLoad = (
	doc: MissionLoadDoc,
	current: boolean
): ServerMissionLoad => ({
	at: doc.at.toISOString(),
	current,
	installedOff: doc.installedOff,
	map: doc.map,
	missing: doc.missing,
	missingCount: doc.missingCount,
	offered: doc.offered,
	playable: doc.playable,
	rafmod: doc.rafmod,
});
