// GET /api/maps: the map library as map cards, every number measured (see
// MapSummary in @hype/contracts/maps). The cards are built once per short
// window for everyone (viewer-independent) and searched, counted, sorted and
// paged in memory with the shared helpers of @hype/contracts/maps-list.
import type {
	MapList,
	MapListQuery,
	MapShot,
	MapSummary,
} from "@hype/contracts/maps";
import { isMenuPicture } from "@hype/contracts/maps-cover";
import { modeOfMap } from "@hype/contracts/maps-limits";
import {
	filterMapList,
	mapModeCounts,
	sortMapList,
	titleFromBsp,
} from "@hype/contracts/maps-list";
import {
	decodeCursor,
	encodeCursor,
	InvalidCursorError,
} from "@hype/db/lib/pagination";

import { getServerViews } from "../servers/live";
import { loadRotations } from "../servers/rotations";
import { cached } from "../stats/cache";
import { mapKey } from "./keys";
import {
	type KnownMap,
	type LiveCounts,
	liveByMap,
	loadEntryFacts,
	loadLibrary,
	type MapEntryFacts,
} from "./list-sources";
import { last30ByMap, NO_PLAY } from "./list-stats";
import { EMPTY_RATING } from "./rating";

/** Cache keys of the list (`clearCache(MAP_LIST_CACHE)` drops them all). */
export const MAP_LIST_CACHE = "maps:list:";
/** Library, records and pictures: staff edits show within a minute. */
const CATALOG_TTL_MS = 60_000;
/** Play numbers: the samples they read come every 5 minutes. */
const LAST30_TTL_MS = 5 * 60_000;
/** Players and servers now. */
const LIVE_TTL_MS = 15_000;

/** A card and the library row it came from (cursors point at the row). */
interface Card {
	id: string;
	summary: MapSummary;
}

/**
 * The library's thumbnail as a picture of unknown size: the map's own menu
 * picture, or a link staff pasted.
 */
export const thumbnailShot = (map: KnownMap): MapShot | null =>
	map.thumbnailUrl && map.addedAt
		? {
				camera: null,
				height: 0,
				id: map.id,
				kind: isMenuPicture(map.thumbnailUrl) ? "menu" : "upload",
				takenAt: map.addedAt.toISOString(),
				tint: null,
				url: map.thumbnailUrl,
				width: 0,
			}
		: null;

/** One card from its library row, record facts, play numbers and live counts. */
export function toSummary(
	map: KnownMap,
	facts: MapEntryFacts | undefined,
	last30: MapSummary["last30"] | undefined,
	live: LiveCounts | undefined
): MapSummary {
	return {
		addedAt: map.addedAt?.toISOString() ?? null,
		cover: facts?.cover ?? thumbnailShot(map),
		creators: facts?.creators ?? [],
		last30: last30 ?? NO_PLAY,
		mode: facts?.mode ?? modeOfMap(map.name),
		name: map.name,
		playersNow: live?.players ?? 0,
		rating: facts?.rating ?? EMPTY_RATING,
		rotationServers: live?.rotation ?? 0,
		serversNow: live?.servers ?? 0,
		title: facts?.title ?? titleFromBsp(map.name),
	};
}

/** The library and its record facts, shared by the list and the map page. */
export const mapCatalog = () =>
	cached(`${MAP_LIST_CACHE}catalog`, CATALOG_TTL_MS, async () => {
		const library = await loadLibrary();
		const facts = await loadEntryFacts(library.map((m) => mapKey(m.name)));
		return { facts, library };
	});

const playNumbers = (names: string[], now: Date) =>
	cached(`${MAP_LIST_CACHE}last30`, LAST30_TTL_MS, () =>
		last30ByMap(names, now)
	);

/** Players and servers now, and servers in rotation, per map (list and page). */
export const liveMapCounts = (now: Date) =>
	cached(`${MAP_LIST_CACHE}live`, LIVE_TTL_MS, async () => {
		const [{ views }, rotations] = await Promise.all([
			getServerViews(now.getTime(), false),
			loadRotations(),
		]);
		return liveByMap(views, rotations.values());
	});

/** Every card, unsorted. */
async function allCards(now: Date): Promise<Card[]> {
	const { facts, library } = await mapCatalog();
	const [last30, live] = await Promise.all([
		playNumbers(
			library.map((m) => m.name),
			now
		),
		liveMapCounts(now),
	]);
	return library.map((map) => {
		const key = mapKey(map.name);
		return {
			id: map.id,
			summary: toSummary(map, facts.get(key), last30.get(key), live.get(key)),
		};
	});
}

/**
 * Index of the first card after `cursor`: right after the card it names,
 * or, when that map left the list, at the position it held.
 */
function startOf(cursor: string | undefined, ids: readonly string[]): number {
	if (!cursor) {
		return 0;
	}
	const decoded = decodeCursor(cursor);
	if (!decoded || typeof decoded.value !== "number") {
		throw new InvalidCursorError();
	}
	const at = ids.indexOf(decoded.id);
	return at >= 0 ? at + 1 : Math.max(0, Math.min(decoded.value, ids.length));
}

/** One page of the list for a search, mode and sort. */
export async function listMaps(
	query: MapListQuery,
	now = new Date()
): Promise<MapList> {
	const cards = await allCards(now);
	const idByName = new Map(cards.map((c) => [c.summary.name, c.id]));
	const summaries = cards.map((c) => c.summary);
	const matching = sortMapList(
		filterMapList(summaries, { mode: query.mode ?? null, q: query.q }),
		query.sort
	);
	const ids = matching.map((m) => idByName.get(m.name) ?? "");
	const start = startOf(query.cursor, ids);
	const items = matching.slice(start, start + query.limit);
	const end = start + items.length;
	const last = items.at(-1);
	return {
		items,
		modes: mapModeCounts(summaries, query.q),
		nextCursor:
			last && end < matching.length
				? encodeCursor(end, idByName.get(last.name))
				: null,
		total: matching.length,
	};
}
