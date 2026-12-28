// GET /api/maps/:name: one map's page, the same for everybody. A map is
// known when staff added it to the library (new_maps) or to a map pool, or
// our servers reported it (its record in `maps`), see ./catalog, or when the
// MvM records list missions on it; any other name is unknown (404).
// Every part is measured or set by staff; see MapDetail in
// @hype/contracts/maps for where each number comes from.
import type { MapDetail } from "@hype/contracts/maps";
import { MapEntryModel } from "@hype/db";
import type { Types } from "mongoose";

import { loadRotations } from "../servers/rotations";
import { BRIEF_STALE_MS, cached, STALE_MS } from "../stats/cache";
import { missionRecords, missionsOfMap } from "../stats/mission-records";
import { loadPeople } from "./detail-people";
import { loadPlayNumbers, type PlayNumbers } from "./detail-play";
import { loadRecordParts, type RecordParts } from "./detail-record";
import { readHeat } from "./heat";
import { mapKey } from "./keys";
import {
	allTimePlay,
	liveMapCounts,
	mapArrivals,
	mapCardGroups,
	mapCatalog,
	toSummary,
} from "./list";
import {
	type KnownMap,
	type LiveCounts,
	loadEntryFacts,
	type MapEntryFacts,
} from "./list-sources";
import { versionRows } from "./versions";

/** Cache keys of the map pages (`clearCache(MAP_DETAIL_CACHE)` drops them). */
export const MAP_DETAIL_CACHE = "maps:detail:";
/** Record and pictures: staff edits show within a minute. */
const RECORD_TTL_MS = 60_000;
/** Play, people and heat: the player samples they read come every 5 minutes. */
const PLAY_TTL_MS = 5 * 60_000;

/** A known map: its library row (or its record or pool entry as one) and facts. */
export interface FoundMap {
	facts: MapEntryFacts | undefined;
	library: boolean;
	map: KnownMap;
}

interface EntryRow {
	_id: Types.ObjectId;
	addedAt?: Date | null;
	createdAt?: Date | null;
	name: string;
}

/** The map `key` as a server's rotation spells it; null when none has it. */
async function rotationMap(key: string): Promise<string | null> {
	const rotations = await loadRotations();
	for (const { groups } of rotations.values()) {
		for (const { maps } of groups) {
			const found = maps.find((map) => mapKey(map) === key);
			if (found) {
				return found;
			}
		}
	}
	return null;
}

/** Whether the MvM records list missions on the map, whatever its mode. */
const loadHasMissions = async (key: string): Promise<boolean> =>
	missionsOfMap(await missionRecords(), key).length > 0;

/** The map named `name` (any case), or null when nobody knows it. */
export async function findMap(name: string): Promise<FoundMap | null> {
	const key = mapKey(name);
	const [{ facts, maps }, arrivals] = await Promise.all([
		mapCatalog(),
		mapArrivals(),
	]);
	const listed = maps.find((m) => mapKey(m.name) === key);
	const cameAt = arrivals.get(key);
	const first = cameAt ? new Date(cameAt) : null;
	if (listed?.library) {
		return {
			facts: facts.get(key),
			library: true,
			map: { ...listed, addedAt: first ?? listed.addedAt },
		};
	}
	const entry = await MapEntryModel.findOne(
		{ name: key },
		{ addedAt: 1, createdAt: 1, name: 1 }
	).lean<EntryRow>();
	const known =
		listed?.name ??
		entry?.name ??
		(await rotationMap(key)) ??
		((await loadHasMissions(key)) ? key : null);
	if (!known) {
		return null;
	}
	const own = await loadEntryFacts([key]);
	return {
		facts: own.get(key),
		library: false,
		map: {
			addedAt:
				first ??
				entry?.addedAt ??
				entry?.createdAt ??
				entry?._id.getTimestamp() ??
				null,
			id: entry ? String(entry._id) : key,
			name: known,
			thumbnailUrl: "",
		},
	};
}

/**
 * The page from its parts; the card's 30 days are the page's own. A version
 * without a picture shows the one of its map's card (#2192).
 */
export function toDetail(
	found: FoundMap,
	parts: {
		familyCover: MapDetail["cover"];
		hasMissions: boolean;
		heat: MapDetail["heat"];
		live: LiveCounts | undefined;
		people: Pick<MapDetail, "records" | "topPlayers">;
		play: PlayNumbers;
		record: RecordParts;
		versions: MapDetail["versions"];
	}
): MapDetail {
	const { last30Full } = parts.play;
	const summary = toSummary(
		found.map,
		found.facts,
		{
			peakPlayers: last30Full.peakPlayers,
			secondsPlayed: last30Full.secondsPlayed,
			uniquePlayers: last30Full.uniquePlayers,
		},
		parts.live
	);
	const cover = summary.cover ?? parts.familyCover;
	const { shots } = parts.record;
	return {
		...summary,
		...parts.record,
		cover,
		shots: shots.length === 0 && cover ? [cover] : shots,
		...parts.play,
		...parts.people,
		hasMissions: parts.hasMissions,
		heat: parts.heat,
		versions: parts.versions,
	};
}

/**
 * The map's versions with their play time (empty when it has only one), and
 * the picture of its card.
 */
async function loadFamily(
	key: string,
	now: Date
): Promise<Pick<MapDetail, "cover" | "versions">> {
	const [groups, { seconds }] = await Promise.all([
		mapCardGroups(now),
		allTimePlay(),
	]);
	const group = groups.find(({ family }) =>
		family.some(({ map }) => mapKey(map.name) === key)
	);
	return group
		? { cover: group.item.cover, versions: versionRows(group.family, seconds) }
		: { cover: null, versions: [] };
}

/** The page of the map named `name`, or null for an unknown map. */
export async function getMapDetail(
	name: string,
	now = new Date()
): Promise<MapDetail | null> {
	const found = await findMap(name);
	if (!found) {
		return null;
	}
	const key = mapKey(found.map.name);
	const at = (part: string) => `${MAP_DETAIL_CACHE}${part}:${key}`;
	const [record, play, people, heat, live, family, hasMissions] =
		await Promise.all([
			cached(
				at("record"),
				RECORD_TTL_MS,
				() => loadRecordParts(found.map, found.library),
				BRIEF_STALE_MS
			),
			cached(
				at("play"),
				PLAY_TTL_MS,
				() => loadPlayNumbers(found.map.name, now),
				STALE_MS
			),
			cached(
				at("people"),
				PLAY_TTL_MS,
				() => loadPeople(found.map.name, now),
				BRIEF_STALE_MS
			),
			cached(at("heat"), PLAY_TTL_MS, () => readHeat(key, now), STALE_MS),
			liveMapCounts(now),
			cached(
				at("family"),
				RECORD_TTL_MS,
				() => loadFamily(key, now),
				BRIEF_STALE_MS
			),
			cached(
				at("missions"),
				RECORD_TTL_MS,
				() => loadHasMissions(key),
				BRIEF_STALE_MS
			),
		]);
	return toDetail(found, {
		familyCover: family.cover,
		hasMissions,
		heat,
		live: live.get(key),
		people,
		play,
		record,
		versions: family.versions,
	});
}
