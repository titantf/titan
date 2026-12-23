// GET /api/maps/:name: one map's page, the same for everybody. A map is
// known when staff added it to the library (new_maps), our servers reported
// it (its record in `maps`) or a server has it in rotation (its map pool);
// any other name is unknown (404).
// Every part is measured or set by staff; see MapDetail in
// @hype/contracts/maps for where each number comes from.
import type { MapDetail } from "@hype/contracts/maps";
import { MapEntryModel } from "@hype/db";
import type { Types } from "mongoose";

import { loadRotations } from "../servers/rotations";
import { cached } from "../stats/cache";
import { loadPeople } from "./detail-people";
import { loadPlayNumbers, type PlayNumbers } from "./detail-play";
import { loadRecordParts, type RecordParts } from "./detail-record";
import { readHeat } from "./heat";
import { mapKey } from "./keys";
import { liveMapCounts, mapCatalog, toSummary } from "./list";
import {
	type KnownMap,
	type LiveCounts,
	loadEntryFacts,
	type MapEntryFacts,
} from "./list-sources";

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

/** The map named `name` (any case), or null when nobody knows it. */
export async function findMap(name: string): Promise<FoundMap | null> {
	const key = mapKey(name);
	const { facts, library } = await mapCatalog();
	const listed = library.find((m) => mapKey(m.name) === key);
	if (listed) {
		return { facts: facts.get(key), library: true, map: listed };
	}
	const entry = await MapEntryModel.findOne(
		{ name: key },
		{ addedAt: 1, createdAt: 1, name: 1 }
	).lean<EntryRow>();
	const known = entry?.name ?? (await rotationMap(key));
	if (!known) {
		return null;
	}
	const own = await loadEntryFacts([key]);
	return {
		facts: own.get(key),
		library: false,
		map: {
			addedAt: entry
				? (entry.addedAt ?? entry.createdAt ?? entry._id.getTimestamp())
				: null,
			id: entry ? String(entry._id) : key,
			name: known,
			thumbnailUrl: "",
		},
	};
}

/** The page from its parts; the card's 30 days are the page's own. */
export function toDetail(
	found: FoundMap,
	parts: {
		heat: MapDetail["heat"];
		live: LiveCounts | undefined;
		people: Pick<MapDetail, "records" | "topPlayers">;
		play: PlayNumbers;
		record: RecordParts;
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
	return {
		...summary,
		...parts.record,
		...parts.play,
		...parts.people,
		heat: parts.heat,
	};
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
	const [record, play, people, heat, live] = await Promise.all([
		cached(at("record"), RECORD_TTL_MS, () =>
			loadRecordParts(found.map, found.library)
		),
		cached(at("play"), PLAY_TTL_MS, () => loadPlayNumbers(found.map.name, now)),
		cached(at("people"), PLAY_TTL_MS, () => loadPeople(found.map.name, now)),
		cached(at("heat"), PLAY_TTL_MS, () => readHeat(key, now)),
		liveMapCounts(now),
	]);
	return toDetail(found, { heat, live: live.get(key), people, play, record });
}
