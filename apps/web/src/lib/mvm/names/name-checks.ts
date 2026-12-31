// Names of map places the mission's map does not have (#919): spawn points
// (shared with the server) and tank paths, without which a tank does not drive.
// Only for maps whose names are listed; another version of a map can have
// other ones.

import {
	missingFrom,
	namesOn,
	spawnPointChecks,
} from "@hype/contracts/mvm/place-checks";

import type { Mission, WaveSpawn } from "../mission";
import { type Check, checkAt, spawnWhere, type Where } from "../mission-checks";
import { ownNames } from "./own";

/** The names of one map in lower case; null where they are not known. */
export interface MapPlaces {
	paths: ReadonlySet<string> | null;
	points: ReadonlySet<string> | null;
}

const NOT_KNOWN: MapPlaces = { paths: null, points: null };

/** What titan.tf knows of the map with exactly this name. */
export async function loadMapPlaces(map: string): Promise<MapPlaces> {
	if (!map.trim()) {
		return NOT_KNOWN;
	}
	const [spawns, objects] = await Promise.all([
		import("@hype/contracts/mvm/map-spawns"),
		import("./map-objects.json"),
	]);
	return {
		paths: namesOn(map, objects.default.paths),
		points: namesOn(map, spawns.MAP_SPAWNS),
	};
}

/** What is wrong with the places of the mission that its map does not have. */
export function placeChecks(
	mission: Mission,
	{ paths, points }: MapPlaces
): Check[] {
	const map = mission.map.trim();
	const pathChecks = ({ spawner }: WaveSpawn, at: Where): Check[] => {
		if (!paths || spawner?.kind !== "tank") {
			return [];
		}
		const made = ownNames(mission, "path").defined;
		return missingFrom([spawner.startNode], paths, made).map((name) =>
			checkAt(
				at,
				"warning",
				`${map} has no tank path point ${name}, so the tank has no way to drive`
			)
		);
	};
	return [
		...mission.waves.flatMap((wave, w) =>
			wave.spawns.flatMap((spawn) =>
				pathChecks(spawn, spawnWhere(w, wave, spawn))
			)
		),
		...spawnPointChecks(mission, points),
	];
}
