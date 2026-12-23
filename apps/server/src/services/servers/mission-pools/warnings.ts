// What will not play as staff think it does (titantf/titan#1488): facts about
// one server and the pools that reach it, and the words for them. Pure rules;
// for one server: ./final, for a draft before it is saved: ./check.
import {
	type FinalMission,
	MISSION_ORIGINS,
	type MissionPoolEntry,
	type MissionWarning,
	type MissionWarningKind,
	missionKey,
	type ServerMission,
} from "@hype/contracts/staff-mission-pools";

import { missionNow } from "../map-pools/renames";
import { finalMissions, type MissionLayer } from "./resolve";
import type { MissionLoadDoc } from "./states";

/** One thing that is wrong on one server. */
export interface MissionFact {
	kind: MissionWarningKind;
	/** Lower case. */
	map: string;
	/** The missions it is about; none when it is about the map. */
	missions: string[];
}

export interface FactsInput {
	/** Its report is about the list it gets now (./states `usesList`). */
	current: boolean;
	/** Maps, lower case, to tell of when nothing is on there. */
	emptyOf: ReadonlySet<string>;
	known: readonly ServerMission[];
	layers: readonly MissionLayer[];
	load: MissionLoadDoc | null;
	/** The maps of its map pool, lower case; null when it has no pool. */
	maps: readonly string[] | null;
}

/** Most names in one warning; the rest is a number. */
const MISSIONS_NAMED = 5;
const PLACES_NAMED = 3;

const mapOf = (mission: { map: string }) => mission.map.toLowerCase();

/** Maps whose every mission is off: ./resolve lets them play all of theirs. */
export function mapsWithNothingOn(missions: readonly FinalMission[]): string[] {
	const on = new Set(missions.filter((m) => m.on).map(mapOf));
	return [...new Set(missions.map(mapOf))].filter((map) => !on.has(map));
}

/** One fact per map, with the names of its missions. */
function byMap(
	kind: MissionWarningKind,
	missions: readonly { map: string; name: string }[]
): MissionFact[] {
	const names = new Map<string, string[]>();
	for (const mission of missions) {
		const map = mapOf(mission);
		names.set(map, [...(names.get(map) ?? []), mission.name]);
	}
	return [...names].map(([map, list]) => ({ kind, map, missions: list }));
}

/**
 * Missions somebody switched on for this server or its template. The pool for
 * all has the maps of every server, so a map this server lacks is no mistake
 * there.
 */
const OWN = MISSION_ORIGINS.indexOf("template");
const isOwn = (mission: FinalMission) =>
	MISSION_ORIGINS.indexOf(mission.origin) >= OWN;

/** Entries that are on, whose mission is not in the global list any more. */
function goneMissions(
	known: readonly ServerMission[],
	layers: readonly MissionLayer[]
): { map: string; name: string }[] {
	const names = new Set(known.map((mission) => missionKey(mission.name)));
	const last = new Map<string, MissionPoolEntry>();
	for (const entry of layers.flatMap((layer) => layer.entries)) {
		const key = missionKey(missionNow(entry.mission));
		if (!names.has(key)) {
			last.set(key, entry);
		}
	}
	return [...last.values()]
		.filter((entry) => entry.on)
		.map(({ map, mission }) => ({ map, name: mission }));
}

/** Everything that is wrong with the missions of one server. */
export function missionFacts(input: FactsInput): MissionFact[] {
	const { current, emptyOf, known, layers, load } = input;
	const maps = input.maps ? new Set(input.maps) : null;
	const has = (mission: { map: string }) => !maps || maps.has(mapOf(mission));
	const on = finalMissions(known, layers).filter((mission) => mission.on);
	const here = on.filter(has);
	const covered = new Set(on.map(mapOf));
	const noNav = new Set(load?.noNav ?? []);
	const missing = new Set((load?.missing ?? []).map(missionKey));
	return [
		...byMap(
			"map",
			on.filter((mission) => isOwn(mission) && !has(mission))
		),
		...byMap(
			"nav",
			here.filter((mission) => noNav.has(mapOf(mission)))
		),
		...byMap(
			"file",
			// A server fetches a file titan keeps by itself: that one is only
			// missing when the server already uses the list with it.
			here.filter(
				(mission) =>
					missing.has(missionKey(mission.name)) &&
					(mission.sha256 === null || current)
			)
		),
		...byMap(
			"rafmod",
			load && !load.rafmod ? here.filter((m) => m.needsRafmod) : []
		),
		...byMap("gone", goneMissions(known, layers).filter(has)),
		...[...emptyOf]
			.filter((map) => has({ map }) && !covered.has(map))
			.map((map): MissionFact => ({ kind: "empty", map, missions: [] })),
	];
}

/** `a, b and 4 more`. */
function someOf(names: readonly string[], most: number): string {
	const more = names.length - most;
	return more > 0
		? `${names.slice(0, most).join(", ")} and ${more} more`
		: names.join(", ");
}

/** Server names as one place in a sentence. */
export const placesInWords = (names: readonly string[]): string =>
	someOf(names, PLACES_NAMED);

const TEXTS: Record<
	MissionWarningKind,
	(map: string, missions: string, where: string) => string
> = {
	empty: (map, _missions, where) =>
		`Nothing is on for ${map} on ${where}, so it plays every mission installed there`,
	file: (_map, missions, where) =>
		`The mission file is not on ${where}: ${missions}`,
	gone: (_map, missions, where) =>
		`No longer on the mission list, so not played on ${where}: ${missions}`,
	map: (map, missions, where) =>
		`${map} is not in the map pool of ${where}, so this does not play there: ${missions}`,
	nav: (map, _missions, where) =>
		`${map} has no nav file on ${where}, so robots cannot walk there`,
	rafmod: (_map, missions, where) =>
		`Needs rafmod, which does not run on ${where}: ${missions}`,
};

export const toWarning = (
	{ kind, map, missions }: MissionFact,
	where: string
): MissionWarning => ({
	kind,
	map,
	text: TEXTS[kind](map, someOf(missions, MISSIONS_NAMED), where),
});
