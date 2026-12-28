/**
 * Pure helpers for what a server plays (titantf/titan#763): its rotation
 * filtered by a search, the time on the current map, and a map's display
 * name. Bun-tested in rotation-model.test.ts.
 */
import { byText } from "@hype/contracts/list-options";
import { mapNames, playedMapName } from "@hype/contracts/map-names";
import type {
	RotationGroup,
	ServerRotation,
} from "@hype/contracts/server-rotation";
import { bareMap, sameMap } from "@hype/contracts/server-rotation-rules";
import type { Route } from "next";

/** A Workshop map known only by its id ("workshop_123"). */
const WORKSHOP_ONLY_ID = /^(?:workshop_)?(\d+)$/i;
const MINUTE = 60_000;

/** The page of a map, by the name a server or a rotation gives it. */
export const mapHref = (map: string): Route =>
	`/maps/${encodeURIComponent(bareMap(map))}` as Route;

/**
 * "cp_orange_transport_alpha3" → "Orange Transport": as players say it, for
 * maps the API did not name. A list of maps uses `mapNames`, which tells two
 * versions of one map apart.
 */
export function prettyMap(map: string): string {
	const id = WORKSHOP_ONLY_ID.exec(bareMap(map))?.[1];
	return id ? `Workshop map ${id}` : playedMapName(map);
}

/** Maps to pick from in a list, by the names players know them by, A to Z. */
export const mapOptions = (
	maps: readonly string[]
): { label: string; value: string }[] =>
	Array.from(mapNames(maps), ([value, label]) => ({ label, value })).sort(
		byText(({ label }) => label)
	);

/**
 * How long the current map has been on: "under a minute", "12 min",
 * "1 h", "2 h 5 min". "" without a start or with a start in the future.
 */
export function mapTimeLabel(since: string | null, now: number): string {
	if (!since) {
		return "";
	}
	const start = new Date(since).getTime();
	if (Number.isNaN(start) || start > now + MINUTE) {
		return "";
	}
	const minutes = Math.floor(Math.max(0, now - start) / MINUTE);
	if (minutes < 1) {
		return "under a minute";
	}
	if (minutes < 60) {
		return `${minutes} min`;
	}
	const hours = Math.floor(minutes / 60);
	const rest = minutes % 60;
	return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

/**
 * The groups of a rotation that match a search: a group whose name matches
 * keeps all its maps, else only the maps whose file or display name match.
 * Empty groups are left out; an empty search keeps everything.
 */
export function filterRotation(
	rotation: ServerRotation,
	query: string
): RotationGroup[] {
	const q = query.trim().toLowerCase();
	if (!q) {
		return rotation.groups;
	}
	const out: RotationGroup[] = [];
	for (const group of rotation.groups) {
		if (group.name?.toLowerCase().includes(q)) {
			out.push(group);
			continue;
		}
		const maps = group.maps.filter(
			(map) =>
				map.toLowerCase().includes(q) ||
				prettyMap(map).toLowerCase().includes(q)
		);
		if (maps.length > 0) {
			out.push({ maps, name: group.name });
		}
	}
	return out;
}

/** Whether `group` holds the map on now (the group players are in). */
export const groupHas = (group: RotationGroup, map: string | null): boolean =>
	Boolean(map) && group.maps.some((name) => sameMap(name, map ?? ""));
