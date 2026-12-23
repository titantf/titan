// The unsaved state of the mission pool editor: what staff changed on the page
// before they press Save. Pure, so every edit is covered by a test.
import {
	type ListedMission,
	MISSION_POOL_NAME_MAX,
	type MissionPool,
	type MissionPoolContent,
	type MissionPoolEntry,
	missionEntriesProblem,
	missionKey,
} from "@hype/contracts/staff-mission-pools";

type Entries = readonly MissionPoolEntry[];
/** Missions by `missionKey`. */
type Keys = ReadonlySet<string>;

const keyOf = (entry: MissionPoolEntry) => missionKey(entry.mission);
const mapKey = (map: string) => map.toLowerCase();

export const draftOf = ({
	description,
	entries,
	name,
}: MissionPool): MissionPoolContent => ({ description, entries, name });

const sameEntries = (a: Entries, b: Entries) =>
	a.length === b.length &&
	a.every((entry, at) => {
		const other = b[at];
		return (
			entry === other ||
			(other !== undefined &&
				entry.map === other.map &&
				entry.mission === other.mission &&
				entry.on === other.on &&
				entry.weight === other.weight)
		);
	});

/** The fields to send: only what differs from the saved pool. */
export function draftChanges(
	draft: MissionPoolContent,
	saved: MissionPoolContent
): Partial<MissionPoolContent> {
	const name = draft.name.trim();
	const description = draft.description.trim();
	return {
		...(name === saved.name ? {} : { name }),
		...(description === saved.description ? {} : { description }),
		...(sameEntries(draft.entries, saved.entries)
			? {}
			: { entries: draft.entries }),
	};
}

/** Change the entries of some missions; the others stay as they are. */
export const changeEntries = (
	entries: Entries,
	keys: Keys,
	patch: Partial<Pick<MissionPoolEntry, "on" | "weight">>
): MissionPoolEntry[] =>
	entries.map((entry) =>
		keys.has(keyOf(entry)) ? { ...entry, ...patch } : entry
	);

export const removeEntries = (
	entries: Entries,
	keys: Keys
): MissionPoolEntry[] => entries.filter((entry) => !keys.has(keyOf(entry)));

/** Add missions at the end, on and as often as any other; known ones stay. */
export function addMissions(
	entries: Entries,
	missions: readonly Pick<ListedMission, "map" | "name">[]
): MissionPoolEntry[] {
	const seen = new Set(entries.map(keyOf));
	const added: MissionPoolEntry[] = [];
	for (const { map, name } of missions) {
		if (!seen.has(missionKey(name))) {
			seen.add(missionKey(name));
			added.push({ map, mission: name, on: true, weight: 1 });
		}
	}
	return [...entries, ...added];
}

/**
 * Put a mission at place `to` (from 0) among the missions of its map. Those
 * keep the slots they had in the whole list, so other maps do not move.
 */
export function moveInMap(
	entries: Entries,
	key: string,
	to: number
): MissionPoolEntry[] {
	const next = [...entries];
	const moved = entries.find((entry) => keyOf(entry) === key);
	if (!moved) {
		return next;
	}
	const slots = entries.flatMap((entry, at) =>
		mapKey(entry.map) === mapKey(moved.map) ? [at] : []
	);
	const order = slots
		.flatMap((slot) => entries[slot] ?? [])
		.filter((entry) => entry !== moved);
	order.splice(Math.max(0, Math.min(to, order.length)), 0, moved);
	for (const [place, slot] of slots.entries()) {
		next[slot] = order[place] ?? moved;
	}
	return next;
}

/** One entry of the pool with what the mission list knows about it. */
export interface MissionRow {
	entry: MissionPoolEntry;
	key: string;
	/** Null when the mission is not on the list (any more). */
	mission: ListedMission | null;
}

export function missionRows(
	entries: Entries,
	missions: readonly ListedMission[]
): MissionRow[] {
	const known = new Map(missions.map((m) => [missionKey(m.name), m]));
	return entries.map((entry) => {
		const key = keyOf(entry);
		return { entry, key, mission: known.get(key) ?? null };
	});
}

export interface MapGroup {
	map: string;
	rows: MissionRow[];
}

/** Rows by map, maps A to Z, the missions of a map in their order. */
export function groupByMap(rows: readonly MissionRow[]): MapGroup[] {
	const groups = new Map<string, MapGroup>();
	for (const row of rows) {
		const { map } = row.entry;
		const group = groups.get(mapKey(map));
		if (group) {
			group.rows.push(row);
		} else {
			groups.set(mapKey(map), { map, rows: [row] });
		}
	}
	return [...groups.values()].sort((a, b) => a.map.localeCompare(b.map));
}

/** Missions of the list that are not in the pool yet, by map and name. */
export function missionsToAdd(
	missions: readonly ListedMission[],
	entries: Entries
): ListedMission[] {
	const seen = new Set(entries.map(keyOf));
	return missions
		.filter((mission) => !seen.has(missionKey(mission.name)))
		.sort(
			(a, b) => a.map.localeCompare(b.map) || a.label.localeCompare(b.label)
		);
}

/** The entries a new pool takes from another one: those still on the list. */
export const entriesToCopy = (
	entries: Entries,
	missions: readonly ListedMission[]
): MissionPoolEntry[] =>
	missionRows(entries, missions).flatMap(({ entry, mission }) =>
		mission ? [entry] : []
	);

/** Why the draft cannot be saved, in words; null when it can. */
export function draftProblem(draft: MissionPoolContent): string | null {
	const name = draft.name.trim();
	if (!name) {
		return "Give the pool a name.";
	}
	if (name.length > MISSION_POOL_NAME_MAX) {
		return `A name has at most ${MISSION_POOL_NAME_MAX} characters.`;
	}
	const problem = missionEntriesProblem(draft.entries);
	return problem ? `${problem}.` : null;
}
