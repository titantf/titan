// Pure helpers of the map list (GET /api/maps, apps/server
// services/maps/list.ts): the title from a BSP name, search, mode counts and
// the sort orders. Zod-free, so the web can use them without a schema chunk.
import { playedMapName } from "./map-names";
import type {
	MapListItem,
	MapMode,
	MapModeCount,
	MapSort,
	MapSummary,
} from "./maps";
import {
	MAP_MODE_LABEL,
	MAP_MODES,
	MAP_RATED_MIN,
	MAP_ROW_SIZE,
	MAP_UPDATED_DAYS,
	type MapRow,
} from "./maps-limits";
import { splitMapVersion } from "./maps-versions";

/**
 * Display title from a BSP name: the words after the mode prefix, without
 * version tags, as players say them ("cp_badlands" -> "Badlands",
 * "pl_upward_rc2" -> "Upward", "mvm_swirl_event_rc8a" -> "Swirl Event").
 * Falls back to the name itself.
 */
export function titleFromBsp(name: string): string {
	const { base } = splitMapVersion(name);
	return base.includes("_")
		? playedMapName(name)
		: name.trim().slice(0, base.length);
}

/** Lower-case words of a search ("Dust  Bowl" -> ["dust", "bowl"]). */
const searchWords = (q: string) => q.toLowerCase().split(" ").filter(Boolean);

/** What players also call a mode, next to its label. */
const MODE_ALIASES: Partial<Record<MapMode, readonly string[]>> = {
	mvm: ["mann versus machine"],
	slender: ["sf2", "slender"],
	vsh: [
		"ff2",
		"freak fortress",
		"freak fortress 2",
		"saxton hale",
		"vs saxton hale",
	],
};

/** A mode's name as it is typed: "Mann vs. Machine" -> "mann vs machine". */
const typedName = (text: string) =>
	searchWords(text.replaceAll(".", "")).join(" ");

/** The mode of every label and alias. */
const MODE_BY_NAME: ReadonlyMap<string, MapMode> = new Map(
	MAP_MODES.flatMap((mode) =>
		[MAP_MODE_LABEL[mode], ...(MODE_ALIASES[mode] ?? [])].map(
			(name): [string, MapMode] => [typedName(name), mode]
		)
	)
);

/** A map, with its other versions where the list has them. */
type Searchable = Pick<MapSummary, "creators" | "mode" | "name" | "title"> & {
	versions?: readonly { name: string }[];
};

/**
 * True when every word of `q` is in the map's BSP name, the name of one of
 * its versions, its title or a creator, or when `q` is the name of its mode
 * ("freak fortress", but not "hill" alone).
 */
export function matchesMapSearch(map: Searchable, q: string): boolean {
	const terms = searchWords(q);
	if (terms.length === 0) {
		return true;
	}
	if (MODE_BY_NAME.get(typedName(q)) === map.mode) {
		return true;
	}
	const haystack = [
		map.name,
		map.title,
		...map.creators.map((c) => c.name),
		...(map.versions ?? []).map((v) => v.name),
	]
		.join(" ")
		.toLowerCase();
	return terms.every((term) => haystack.includes(term));
}

/** Maps matching the search and, when given, the mode. */
export function filterMapList<T extends MapSummary>(
	maps: readonly T[],
	{ mode, q }: { mode: MapMode | null; q: string }
): T[] {
	return maps.filter(
		(map) => (mode === null || map.mode === mode) && matchesMapSearch(map, q)
	);
}

const byTitle = (a: MapSummary, b: MapSummary) =>
	a.title.localeCompare(b.title, "en", { sensitivity: "base" }) ||
	a.name.localeCompare(b.name, "en");

/** A map, with the numbers of the list where they are known. */
type Sortable = MapSummary &
	Partial<Pick<MapListItem, "allTimeSeconds" | "updatedAt" | "weekSeconds">>;

const time = (iso: string | null | undefined) =>
	iso ? Date.parse(iso) || 0 : 0;

const DAY_MS = 86_400_000;

const byPlay = (a: Sortable, b: Sortable) =>
	b.last30.secondsPlayed - a.last30.secondsPlayed ||
	b.playersNow - a.playersNow ||
	byTitle(a, b);

/** 2 with enough ratings to rank, 1 with fewer, 0 without any. */
const ratedStep = ({ rating }: Sortable) =>
	Number(rating.count > 0) + Number(rating.count >= MAP_RATED_MIN);

const COMPARE: Record<MapSort, (a: Sortable, b: Sortable) => number> = {
	alltime: (a, b) =>
		(b.allTimeSeconds ?? 0) - (a.allTimeSeconds ?? 0) || byPlay(a, b),
	name: byTitle,
	newest: (a, b) => time(b.addedAt) - time(a.addedAt) || byPlay(a, b),
	played: byPlay,
	players: (a, b) => b.playersNow - a.playersNow || byPlay(a, b),
	// Maps with few ratings come after the ones with enough, unrated ones
	// last; among equal averages, more ratings first.
	rating: (a, b) =>
		ratedStep(b) - ratedStep(a) ||
		b.rating.average - a.rating.average ||
		b.rating.count - a.rating.count ||
		byTitle(a, b),
	updated: (a, b) => time(b.updatedAt) - time(a.updatedAt) || byPlay(a, b),
	week: (a, b) => (b.weekSeconds ?? 0) - (a.weekSeconds ?? 0) || byPlay(a, b),
};

/** A sorted copy; ties fall back to the title, so the order is stable. */
export function sortMapList<T extends Sortable>(
	maps: readonly T[],
	sort: MapSort
): T[] {
	return [...maps].sort(COMPARE[sort]);
}

/** Which maps a row may show: the ones its sort says something about. */
const IN_ROW: Record<MapRow, (map: Sortable, now: Date) => boolean> = {
	alltime: (map) => (map.allTimeSeconds ?? 0) > 0,
	newest: (map) => map.addedAt !== null,
	players: (map) => map.playersNow > 0,
	rating: (map) => map.rating.count >= MAP_RATED_MIN,
	updated: (map, now) =>
		time(map.updatedAt) > now.getTime() - MAP_UPDATED_DAYS * DAY_MS,
	week: (map) => (map.weekSeconds ?? 0) > 0,
};

/** The maps of a row: the first ones of the list in the row's sort. */
export const mapRowItems = <T extends Sortable>(
	maps: readonly T[],
	row: MapRow,
	now: Date
): T[] =>
	sortMapList(
		maps.filter((map) => IN_ROW[row](map, now)),
		row
	).slice(0, MAP_ROW_SIZE);

/** Sorted maps with the ones whose whole title was typed before the rest. */
export function typedTitleFirst<T extends Pick<MapSummary, "title">>(
	maps: readonly T[],
	q: string
): T[] {
	const typed = searchWords(q).join(" ");
	const isTyped = (map: T) => map.title.toLowerCase() === typed;
	return [...maps.filter(isTyped), ...maps.filter((map) => !isTyped(map))];
}

/** Maps per mode among those matching `q` (modes with none left out). */
export function mapModeCounts(
	maps: readonly MapSummary[],
	q: string
): MapModeCount[] {
	const counts = new Map<MapMode, number>();
	for (const map of maps) {
		if (matchesMapSearch(map, q)) {
			counts.set(map.mode, (counts.get(map.mode) ?? 0) + 1);
		}
	}
	return [...counts].map(([mode, count]) => ({ count, mode }));
}
