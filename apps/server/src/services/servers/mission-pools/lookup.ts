// Reads that every mission pool routine shares (titantf/titan#1488): the
// global mission list, and which pools reach which server. The rules:
// ./resolve.
import { bareMap } from "@hype/contracts/server-rotation";
import {
	MISSION_TIERS,
	type MissionTier,
	type PoolMission,
} from "@hype/contracts/staff-map-pools";
import {
	type ListedMission,
	type MissionPoolContent,
	type MissionPoolEntry,
	type MissionSource,
	type MissionTarget,
	missionKey,
	type ServerMission,
} from "@hype/contracts/staff-mission-pools";
import {
	GameServerModel,
	MissionPoolModel,
	type mongoose,
	ServerMissionModel,
	ServerTemplateModel,
} from "@hype/db";

import { loadProfileCards } from "../../core/user-cards";
import { POOL_MISSIONS, parseMissions } from "../map-pools/catalog";
import { missionNow } from "../map-pools/renames";
import { mvmServerMaps } from "../rotations";
import archive from "./missions-archive.json";
import rafmodNames from "./missions-rafmod.json";
import type { MissionLayer } from "./resolve";

type Id = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

/** A stored mission pool. */
export interface MissionPoolDoc {
	_id: Id;
	description: string;
	entries: MissionPoolEntry[];
	forAll: boolean;
	name: string;
	revision: number;
	serverIds: Id[];
	templateIds: Id[];
	updatedAt: Date;
}

/** A stored mission, without its file. */
export interface ServerMissionDoc {
	_id: Id;
	bytes: number;
	label: string;
	makerId: Id | null;
	map: string;
	name: string;
	needsRafmod: boolean;
	sha256: string;
	source: "maker" | "upload";
	submissionId: Id | null;
	tier: string;
	updatedAt: Date;
	waves: number;
}

/**
 * The shipped missions that TF2 without the rafmod add-on refuses, crashes on
 * or plays without some of their robots (titantf/titan#3146). Add a new one here.
 */
const RAFMOD = new Set(rafmodNames.map(missionKey));

const shipped = (
	map: string,
	mission: PoolMission,
	source: MissionSource
): ServerMission => ({
	...mission,
	makerId: null,
	map,
	needsRafmod: RAFMOD.has(missionKey(mission.name)),
	sha256: null,
	source,
});

/**
 * Every mission that ships with the servers: titan's own list, then the old
 * servers' missions (./missions-archive.json, by `bun run game:missions`).
 */
export const SHIPPED_MISSIONS: readonly ServerMission[] = [
	...Object.entries(POOL_MISSIONS).flatMap(([map, missions]) =>
		missions.map((mission) =>
			// The list knows no wave count for TF2's own missions, only for those.
			shipped(map, mission, mission.waves === 0 ? "stock" : "repo")
		)
	),
	...Object.entries(archive).flatMap(([map, row]) =>
		parseMissions(row).map((mission) => shipped(map, mission, "archive"))
	),
];

const isTier = (value: string): value is MissionTier =>
	(MISSION_TIERS as readonly string[]).includes(value);

export const toServerMission = (doc: ServerMissionDoc): ServerMission => ({
	label: doc.label,
	makerId: doc.makerId ? String(doc.makerId) : null,
	map: doc.map,
	name: doc.name,
	needsRafmod: doc.needsRafmod,
	sha256: doc.sha256,
	source: doc.source,
	tier: isTier(doc.tier) ? doc.tier : "other",
	waves: doc.waves,
});

/** The global mission list: the shipped ones, then the stored ones by name. */
export async function allMissions(session?: Session): Promise<ServerMission[]> {
	const docs = await ServerMissionModel.find()
		.sort({ name: 1 })
		.session(session ?? null)
		.lean<ServerMissionDoc[]>();
	return [...SHIPPED_MISSIONS, ...docs.map(toServerMission)];
}

/**
 * Names of the players who made these missions, by user id. A player without a
 * profile or a name is not in it.
 */
export async function makerNames(
	missions: readonly ServerMission[]
): Promise<Map<string, string>> {
	const cards = await loadProfileCards(
		missions.map((mission) => mission.makerId),
		{ by: "userId" }
	);
	return new Map(
		[...cards]
			.map(([id, card]): [string, string] => [id, card.name.trim()])
			.filter(([, name]) => name !== "")
	);
}

/** The global mission list for staff, with who made each mission. */
export async function listedMissions(): Promise<ListedMission[]> {
	const missions = await allMissions();
	const makers = await makerNames(missions);
	return missions.map((mission) => ({
		...mission,
		maker: makers.get(mission.makerId ?? "") ?? null,
	}));
}

export const allMissionPools = (session?: Session): Promise<MissionPoolDoc[]> =>
	MissionPoolModel.find()
		.sort({ name: 1 })
		.collation({ locale: "en", strength: 2 })
		.session(session ?? null)
		.lean<MissionPoolDoc[]>()
		.exec();

/**
 * The stored missions that no pool in use has on, such as one that was taken
 * out after a test. A server never falls back to a stored mission (./resolve),
 * only to the shipped ones.
 */
async function storedAndOff(
	known: readonly ServerMission[]
): Promise<Set<string>> {
	const unused = new Set(
		known
			.filter((mission) => mission.sha256 !== null)
			.map((mission) => missionKey(mission.name))
	);
	if (unused.size === 0) {
		return unused;
	}
	for (const pool of await allMissionPools()) {
		if (pool.forAll || pool.serverIds.length + pool.templateIds.length > 0) {
			for (const { mission, on } of pool.entries) {
				if (on) {
					unused.delete(missionKey(mission));
					unused.delete(missionKey(missionNow(mission)));
				}
			}
		}
	}
	return unused;
}

/**
 * The missions no server plays, by `missionKey`: the stored ones that are on
 * nowhere, and every one whose map no MvM server has. The old servers' list
 * (./missions-archive.json) has missions of maps that never came back.
 */
export async function unusedMissions(
	known: readonly ServerMission[]
): Promise<Set<string>> {
	const [unused, maps] = await Promise.all([
		storedAndOff(known),
		mvmServerMaps(),
	]);
	if (maps) {
		for (const { map, name } of known) {
			if (!maps.has(bareMap(map).toLowerCase())) {
				unused.add(missionKey(name));
			}
		}
	}
	return unused;
}

export const missionContentOf = (doc: MissionPoolDoc): MissionPoolContent => ({
	description: doc.description,
	entries: doc.entries.map(({ map, mission, on, weight }) => ({
		map,
		mission,
		on,
		weight,
	})),
	name: doc.name,
});

const has = (ids: readonly Id[], id: string) =>
	ids.some((other) => String(other) === id);

/** The pool of a target; undefined when it has none. */
export const poolOfTarget = (
	pools: readonly MissionPoolDoc[],
	target: MissionTarget
): MissionPoolDoc | undefined =>
	pools.find((pool) => {
		if (target.scope === "global") {
			return pool.forAll;
		}
		return target.scope === "template"
			? has(pool.templateIds, target.templateId)
			: has(pool.serverIds, target.serverId);
	});

/** The pools that reach a server, for ./resolve. */
export function layersOf(
	pools: readonly MissionPoolDoc[],
	serverId: string,
	templateId: string | null
): MissionLayer[] {
	const targets: MissionTarget[] = [
		{ scope: "global" },
		...(templateId ? [{ scope: "template" as const, templateId }] : []),
		{ scope: "server", serverId },
	];
	return targets.flatMap((target) => {
		const pool = poolOfTarget(pools, target);
		return pool ? [{ entries: pool.entries, scope: target.scope }] : [];
	});
}

/** The servers one of these pools reaches. */
export const serversReached = (
	pools: readonly MissionPoolDoc[],
	templateOf: ReadonlyMap<string, string | null>
): string[] =>
	[...templateOf]
		.filter(
			([serverId, templateId]) =>
				layersOf(pools, serverId, templateId).length > 0
		)
		.map(([serverId]) => serverId);

/** Every game server with the template it is on (null: none). */
export async function serversWithTemplate(
	session?: Session
): Promise<Map<string, string | null>> {
	// One after the other: a session takes one operation at a time.
	const servers = await GameServerModel.find()
		.select("_id")
		.session(session ?? null)
		.lean<{ _id: Id }[]>();
	const templates = await ServerTemplateModel.find()
		.select("serverIds")
		.session(session ?? null)
		.lean<{ _id: Id; serverIds: Id[] }[]>();
	const out = new Map<string, string | null>(
		servers.map((server) => [String(server._id), null])
	);
	for (const template of templates) {
		for (const serverId of template.serverIds) {
			if (out.has(String(serverId))) {
				out.set(String(serverId), String(template._id));
			}
		}
	}
	return out;
}
