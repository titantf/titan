/**
 * Staff console: map pools (`/api/servers/admin/map-pools*`).
 *
 * A pool is a named, ordered list of maps with the missions that are switched
 * off on each Mann vs. Machine map. A game server plays the maps of its pool.
 * Response types plus the rules both sides must agree on (which names a server
 * accepts, how a rotation file is read). No zod here: the web editor imports
 * this file to check a paste before it is sent.
 */
import { heldMap, heldMapMessage } from "./held-maps";
import type { StaffServerPlace } from "./staff-server-place";
import { looksLikeUmc, umcGroups } from "./umc-cycle";

/** Most maps in one pool. */
export const POOL_MAPS_MAX = 1000;
/** Most missions switched off on one map. */
export const POOL_OFF_MISSIONS_MAX = 100;
export const POOL_NAME_MAX = 60;
export const POOL_DESCRIPTION_MAX = 300;
/** Saved versions kept per pool, the newest ones. */
export const POOL_VERSIONS_KEPT = 50;
/** How often a running server reads its pool (titan-server mappool.sp). */
export const POOL_READ_MINUTES = 5;

/**
 * A map name a server can load and that is safe as a file name: starts with a
 * letter, digit or `_`, 63 characters at most, no `..`. Same rule as
 * game/server/mapfetch.py and titan-mapfetch.
 */
const POOL_MAP_RE = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,62}$/;
/** Popfile names follow the map rule, and one of them has a space. */
const POOL_MISSION_RE = /^[A-Za-z0-9_][A-Za-z0-9_. -]{0,62}$/;

export const isPoolMap = (name: string): boolean =>
	POOL_MAP_RE.test(name) && !name.includes("..");

export const isPoolMission = (name: string): boolean =>
	POOL_MISSION_RE.test(name) && !name.includes("..");

/** Longest group name. */
export const POOL_GROUP_MAX = 64;
/** A group goes between quotes in umc_mapcycle.txt: no quotes, braces or `\`. */
const POOL_GROUP_RE = /^[^"{}\\\r\n\t]{0,64}$/;

/** A group name a server can write back (empty: no group). */
export const isPoolGroup = (name: string): boolean =>
	POOL_GROUP_RE.test(name) && name.trim() === name;

export const POOL_GROUP_HINT = `Up to ${POOL_GROUP_MAX} characters, without quotes, braces or \\`;

/** One entry of a pool, whatever the case: a map is in a group once. */
export const poolEntryKey = (entry: { group: string; map: string }): string =>
	`${entry.group.toLowerCase()}\n${entry.map.toLowerCase()}`;

/** "cp_dustbowl", or "cp_dustbowl (Adventure Classics)" in a group. */
export const poolEntryLabel = (entry: {
	group: string;
	map: string;
}): string => (entry.group ? `${entry.map} (${entry.group})` : entry.map);

export const POOL_MAP_HINT =
	"Use letters, digits, _ . and -, up to 63 characters, not starting with . or -";

/** The popfile difficulties titan-mvm knows (titan-mvm/catalog.sp). */
export const MISSION_TIERS = [
	"normal",
	"intermediate",
	"advanced",
	"expert",
	"666",
	"other",
] as const;
export type MissionTier = (typeof MISSION_TIERS)[number];

export const MISSION_TIER_LABELS: Record<MissionTier, string> = {
	"666": "666",
	advanced: "Advanced",
	expert: "Expert",
	intermediate: "Intermediate",
	normal: "Normal",
	other: "Other",
};

/** One mission of a map, named as the in-game mission menu names it. */
export interface PoolMission {
	label: string;
	/** Popfile without `.pop`. */
	name: string;
	tier: MissionTier;
	/** 0 when not known (TF2's own missions). */
	waves: number;
}

export interface PoolMap {
	/**
	 * The map group (a UMC group of umc_mapcycle.txt, shown to players as the
	 * playlist); "" for a plain rotation.
	 */
	group: string;
	map: string;
	/** Popfile names switched off on this map. */
	offMissions: string[];
}

/** A server of the registry, for the assignment list of a pool. */
export interface PoolServer extends StaffServerPlace {
	enabled: boolean;
	id: string;
	/** The pool staff gave it; null = its own rotation file. */
	poolId: string | null;
	/** Last time the server asked for its pool; null = never. */
	readAt: string | null;
	/** The pool version it got then; null when it has none. */
	readRevision: number | null;
	/**
	 * The server template it is on (titantf/titan#690); null when none. A
	 * template with a pool wins over `poolId`.
	 */
	template: PoolServerTemplate | null;
}

/** The template of a server on the map pool screen. */
export interface PoolServerTemplate {
	id: string;
	name: string;
	/** The pool of the template; null = the server keeps its own. */
	poolId: string | null;
}

/** One row of GET /map-pools. */
export interface MapPoolSummary {
	description: string;
	id: string;
	mapCount: number;
	name: string;
	/** Goes up by one with every save; sent back on an edit. */
	revision: number;
	serverIds: string[];
	updatedAt: string | null;
}

export interface MapPool extends MapPoolSummary {
	maps: PoolMap[];
}

export interface MapPoolList {
	items: MapPoolSummary[];
	servers: PoolServer[];
}

/** GET /map-pools/catalog: what an editor can pick from. */
export interface MapPoolCatalog {
	/** Map names of the map library, A to Z. */
	library: string[];
	/** Lower-case map name to its missions. */
	missions: Record<string, PoolMission[]>;
}

/** One saved version of a pool, newest first. */
export interface MapPoolVersion {
	/** "added 2 maps, removed cp_dustbowl". */
	change: string;
	createdAt: string | null;
	mapCount: number;
	revision: number;
}

export interface MapPoolVersionList {
	items: MapPoolVersion[];
}

/** True for a Mann vs. Machine map, the only kind with missions to pick. */
export const isMvmMap = (map: string): boolean =>
	map.toLowerCase().startsWith("mvm_");

/** The missions of a map in a catalog; empty when none are known. */
export const missionsOf = (
	catalog: Pick<MapPoolCatalog, "missions">,
	map: string
): PoolMission[] => {
	const key = map.toLowerCase();
	return Object.hasOwn(catalog.missions, key)
		? (catalog.missions[key] ?? [])
		: [];
};

/** The missions of a map that are still on. */
export function missionsOn(
	missions: readonly PoolMission[],
	offMissions: readonly string[]
): PoolMission[] {
	const off = new Set(offMissions.map((name) => name.toLowerCase()));
	return missions.filter((mission) => !off.has(mission.name.toLowerCase()));
}

const NEWLINE_RE = /\r?\n/;

export interface ParsedRotation {
	/** Maps with their group in order, each once per group. */
	entries: { group: string; map: string }[];
	/** Groups found (0 for a plain list). */
	groups: number;
	/** Lines that are not a map name a server accepts, as typed. */
	invalid: string[];
	/** Map names in order, each once (the first spelling wins). */
	maps: string[];
	/** Lines dropped because the same map came earlier. */
	repeated: number;
}

/** A UMC map cycle: every map of every group, in file order. */
function parseUmcRotation(text: string): ParsedRotation {
	const groups = umcGroups(text);
	const out: ParsedRotation = {
		entries: [],
		groups: groups.length,
		invalid: [],
		maps: [],
		repeated: 0,
	};
	const seen = new Set<string>();
	const names = new Set<string>();
	for (const { group, maps } of groups) {
		if (!isPoolGroup(group)) {
			out.invalid.push(group);
			continue;
		}
		for (const map of maps) {
			const key = poolEntryKey({ group, map });
			if (!isPoolMap(map)) {
				out.invalid.push(map);
			} else if (seen.has(key)) {
				out.repeated += 1;
			} else {
				seen.add(key);
				out.entries.push({ group, map });
				if (!names.has(map.toLowerCase())) {
					names.add(map.toLowerCase());
					out.maps.push(map);
				}
			}
		}
	}
	return out;
}

/**
 * Reads a rotation file: mapcycle.txt (one map per line, `//` starts a
 * comment), or umc_mapcycle.txt (KeyValues), whose groups are kept.
 */
export function parseRotation(text: string): ParsedRotation {
	if (looksLikeUmc(text)) {
		return parseUmcRotation(text);
	}
	const seen = new Set<string>();
	const out: ParsedRotation = {
		entries: [],
		groups: 0,
		invalid: [],
		maps: [],
		repeated: 0,
	};
	for (const raw of text.split(NEWLINE_RE)) {
		const line = (raw.split("//")[0] ?? "").trim();
		if (!line) {
			continue;
		}
		const key = line.toLowerCase();
		if (!isPoolMap(line)) {
			out.invalid.push(line);
		} else if (seen.has(key)) {
			out.repeated += 1;
		} else {
			seen.add(key);
			out.maps.push(line);
			out.entries.push({ group: "", map: line });
		}
	}
	return out;
}

/**
 * Why a list of maps cannot be saved, in words for staff; null when it can.
 * A map whose missions are all off would leave its server with nothing to play.
 */
export function poolMapsProblem(
	maps: readonly PoolMap[],
	missions: MapPoolCatalog["missions"]
): string | null {
	if (maps.length > POOL_MAPS_MAX) {
		return `A pool holds ${POOL_MAPS_MAX} maps at most`;
	}
	const seen = new Set<string>();
	for (const entry of maps) {
		const { group, map, offMissions } = entry;
		if (!isPoolMap(map)) {
			return `"${map}" is not a map name. ${POOL_MAP_HINT}`;
		}
		const held = heldMap(map);
		if (held) {
			return `${map}: ${heldMapMessage(held)}`;
		}
		if (!isPoolGroup(group)) {
			return `"${group}" is not a group name. ${POOL_GROUP_HINT}`;
		}
		const key = poolEntryKey(entry);
		if (seen.has(key)) {
			return group
				? `${map} is in the group ${group} twice`
				: `${map} is in the pool twice`;
		}
		seen.add(key);
		const known = missionsOf({ missions }, map);
		if (known.length > 0 && missionsOn(known, offMissions).length === 0) {
			return `Keep at least one mission on for ${map}, or remove the map`;
		}
	}
	return null;
}
