// The missions a game server plays (titantf/titan#1488), worked out from the
// pools that reach it. Pure rules; the reads: ./lookup, the writes: ./add.
//
// The start is the pool for all servers, or every installed mission while
// there is none. The pool of the server's template goes on top, then the
// server's own: a later pool wins on `on` and `weight` and adds what is new,
// and takes nothing else away. So a pool with one mission never leaves a
// server with only that mission.
import {
	type FinalMission,
	type MissionOrigin,
	type MissionPoolEntry,
	missionKey,
	type ServerMission,
} from "@hype/contracts/staff-mission-pools";

import { missionNow } from "../map-pools/renames";

/** A pool that reaches the server. */
export interface MissionLayer {
	entries: readonly MissionPoolEntry[];
	scope: Exclude<MissionOrigin, "installed">;
}

const LAYERS: readonly MissionLayer["scope"][] = [
	"global",
	"template",
	"server",
];

/**
 * Every mission that some layer names (or that is installed), with where its
 * state comes from. `known` is the global mission list; a pool entry whose
 * mission left that list (pulled after tests, deleted) is dropped. An entry
 * with a name from before a rename means the mission as it is called now.
 */
export function finalMissions(
	known: readonly ServerMission[],
	layers: readonly MissionLayer[]
): FinalMission[] {
	const byKey = new Map(known.map((m) => [missionKey(m.name), m]));
	const out = new Map<string, FinalMission>();
	if (!layers.some((layer) => layer.scope === "global")) {
		for (const mission of known) {
			if (mission.sha256 === null) {
				out.set(missionKey(mission.name), {
					...mission,
					on: true,
					origin: "installed",
					weight: 1,
				});
			}
		}
	}
	const inOrder = LAYERS.flatMap((scope) =>
		layers.filter((layer) => layer.scope === scope)
	);
	for (const { entries, scope } of inOrder) {
		for (const { mission: name, on, weight } of entries) {
			const mission =
				byKey.get(missionKey(name)) ?? byKey.get(missionKey(missionNow(name)));
			if (mission) {
				out.set(missionKey(mission.name), {
					...mission,
					on,
					origin: scope,
					weight,
				});
			}
		}
	}
	return [...out.values()];
}

/** A mission the random pick and the vote may take. */
export type PlayedMission = Omit<FinalMission, "on">;

const played = ({ on: _on, ...mission }: FinalMission): PlayedMission =>
	mission;

const mapOf = (mission: ServerMission) => mission.map.toLowerCase();

/**
 * Every mission a server plays: the ones that are on. A map of the global list
 * with nothing on plays its installed missions: a pool that is empty, or that
 * leaves a map out, never leaves a map without a mission.
 */
export function playedMissions(
	known: readonly ServerMission[],
	layers: readonly MissionLayer[]
): PlayedMission[] {
	const on = finalMissions(known, layers).filter((mission) => mission.on);
	const covered = new Set(on.map(mapOf));
	const rest = known.filter((mission) => !covered.has(mapOf(mission)));
	return [...on, ...finalMissions(rest, [])].map(played);
}

/** The missions of one map a server plays, by the same rules. */
export function missionsOfMap(
	known: readonly ServerMission[],
	layers: readonly MissionLayer[],
	map: string
): PlayedMission[] {
	const key = map.toLowerCase();
	return playedMissions(
		known.filter((mission) => mapOf(mission) === key),
		layers
	);
}

/** True when a server with these pools plays the mission. */
export const playsMission = (
	known: readonly ServerMission[],
	layers: readonly MissionLayer[],
	map: string,
	mission: string
): boolean =>
	missionsOfMap(known, layers, map).some(
		({ name }) => missionKey(name) === missionKey(mission)
	);
