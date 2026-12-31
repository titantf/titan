// Whether a map pool can take the map of the week (titantf/titan#377), and in
// words for staff why not.
import { heldMap, heldMapMessage } from "@hype/contracts/held-maps";
import {
	MAP_MODE_LABEL,
	type MapMode,
	modeOfMap,
} from "@hype/contracts/maps-limits";
import {
	compareMapVersions,
	splitMapVersion,
} from "@hype/contracts/maps-versions";
import {
	type MapPoolCatalog,
	POOL_MAP_FLAG_TEXTS,
	POOL_MAPS_MAX,
	type PoolMap,
	poolMapFlags,
} from "@hype/contracts/staff-map-pools";

import { workshopMapName } from "../map-pools/workshop-names";
import type { FileState } from "./files";

/** Names listed before "and 3 more". */
const NAMES_SHOWN = 5;

export interface PoolServerName {
	id: string;
	name: string;
}

/** Whether a pool's entry is this map; it can name a Workshop map by its id. */
export const isEntryOf = (entry: Pick<PoolMap, "map">, map: string): boolean =>
	workshopMapName(entry.map).toLowerCase() === map.toLowerCase();

const namesOf = (maps: readonly PoolMap[]): string[] =>
	maps.map((entry) => workshopMapName(entry.map));

const prefixOf = (map: string): string =>
	map.slice(0, map.indexOf("_") + 1).toLowerCase();

/**
 * Kinds of map a mode name does not tell: "other" is anything, and each zombie
 * plugin (Super Zombie Fortress, Zombie Mod) plays maps of its own prefix only.
 */
const byPrefix = (mode: MapMode): boolean =>
	mode === "other" || mode === "zombies";

type Modes = MapPoolCatalog["modes"];

/** The mode staff set for the map, else the one of its name. */
const modeIn = (modes: Modes, map: string): MapMode =>
	modes[map.toLowerCase()] ?? modeOfMap(map);

/** A pool supports a mode when it has a map of it already. */
function playsKindOf(
	maps: readonly PoolMap[],
	map: string,
	modes: Modes
): boolean {
	const mode = modeIn(modes, map);
	return namesOf(maps).some((name) =>
		byPrefix(mode)
			? prefixOf(name) === prefixOf(map)
			: modeIn(modes, name) === mode
	);
}

/** The pool's own newer version of the map; null when it has none. */
function newerVersion(maps: readonly PoolMap[], map: string): string | null {
	const { base, version } = splitMapVersion(map);
	const newer = namesOf(maps).find((name) => {
		const own = splitMapVersion(name);
		return own.base === base && compareMapVersions(own.version, version) > 0;
	});
	return newer ?? null;
}

/** Why the pool itself does not take the map; null when it does. */
export function poolRefusal(
	map: string,
	maps: readonly PoolMap[],
	catalog: Pick<MapPoolCatalog, "missionCounts" | "modes" | "noNav">
): string | null {
	const held = heldMap(map);
	if (held) {
		return heldMapMessage(held);
	}
	if (maps.length === 0) {
		return "The pool is empty, so its servers play their own map list.";
	}
	const newer = newerVersion(maps, map);
	if (newer) {
		return `It has a newer version of this map: ${newer}.`;
	}
	if (!playsKindOf(maps, map, catalog.modes)) {
		const mode = modeIn(catalog.modes, map);
		return byPrefix(mode)
			? "It has no maps of this kind."
			: `It has no ${MAP_MODE_LABEL[mode]} maps.`;
	}
	const [flag] = poolMapFlags(catalog, map);
	if (flag) {
		return POOL_MAP_FLAG_TEXTS[flag];
	}
	return maps.length >= POOL_MAPS_MAX ? "The pool is full." : null;
}

const REFUSALS: readonly [Exclude<FileState, "has">, string][] = [
	["missing", "No map file on"],
	["offline", "Offline, so nobody knows if it has the file"],
	["waiting", "Asked if it has the file, no answer yet"],
];

/**
 * Why the servers of the pool keep the map out; null when each one has the
 * file. They share the pool, so one server without it is enough.
 */
export function fileRefusal(
	servers: readonly PoolServerName[],
	files: ReadonlyMap<string, FileState>
): string | null {
	const parts = REFUSALS.flatMap(([state, text]) => {
		const names = servers
			.filter(({ id }) => (files.get(id) ?? "waiting") === state)
			.map(({ name }) => name);
		const more = names.length - NAMES_SHOWN;
		const shown = names.slice(0, NAMES_SHOWN).join(", ");
		return names.length > 0
			? [`${text}: ${shown}${more > 0 ? ` and ${more} more` : ""}.`]
			: [];
	});
	return parts.length > 0 ? parts.join(" ") : null;
}
