/**
 * Multi-Mod map pools (titantf/titan#1511): a pool that holds a whole
 * umc_mapcycle.txt. A category is a vote group of Ultimate Mapchooser; the
 * maps of it are the entries of the pool with its name as `group`. The rules
 * of a save, and the way between a pool and the file. The game server gets the
 * lines `poolUmcLines` gives.
 */
import {
	isPoolGroup,
	POOL_GROUP_HINT,
	type PoolCategory,
	type PoolMap,
	type PoolOption,
	poolEntryKey,
	poolEntryLabel,
} from "./staff-map-pools";
import { isUmcCode, parseUmc, type UmcCategory, writeUmc } from "./umc-file";
import { type UmcScope, umcOptionProblem } from "./umc-options";

/** Most categories in one pool. */
export const POOL_CATEGORIES_MAX = 200;
/** Most options of one category or map. */
export const POOL_OPTIONS_MAX = 40;
/** Longest note of a category or map. */
export const POOL_NOTE_MAX = 1000;

const LEAD_RE = /^[/\s]+/;
const LINE_RE = /\r\n?|\n/;
const CONTROL_RE = /\p{Cc}/gu;

/** A note as it is saved: no empty lines and no `//` in front. */
export const cleanNote = (note: string): string =>
	note
		.split(LINE_RE)
		.map((line) => line.replace(CONTROL_RE, " ").replace(LEAD_RE, "").trim())
		.filter(Boolean)
		.join("\n");

type FullCategory = Required<PoolCategory>;
type FullMap = Required<PoolMap>;

/** A category with every field there. */
export const fullCategory = (category: PoolCategory): FullCategory => ({
	name: category.name,
	note: category.note ?? "",
	off: category.off ?? false,
	options: (category.options ?? []).map(({ key, value }) => ({ key, value })),
});

/** A map of a Multi-Mod pool with every field there. */
export const fullPoolMap = (entry: PoolMap): FullMap => ({
	group: entry.group,
	map: entry.map,
	note: entry.note ?? "",
	off: entry.off ?? false,
	offMissions: entry.offMissions,
	options: (entry.options ?? []).map(({ key, value }) => ({ key, value })),
});

/** What is wrong with the options and the note of a category or a map. */
function extrasProblem(
	scope: UmcScope,
	{ note, options }: { note?: string; options?: readonly PoolOption[] }
): string | null {
	const list = options ?? [];
	if (list.length > POOL_OPTIONS_MAX) {
		return `${POOL_OPTIONS_MAX} options at most`;
	}
	const seen = new Set<string>();
	for (const option of list) {
		const problem = umcOptionProblem(scope, option);
		if (problem) {
			return problem;
		}
		const key = option.key.toLowerCase();
		if (seen.has(key)) {
			return `${option.key} is there twice`;
		}
		seen.add(key);
	}
	const text = note ?? "";
	if (text.length > POOL_NOTE_MAX) {
		return `a note holds ${POOL_NOTE_MAX} characters at most`;
	}
	return text.split("\n").some(isUmcCode)
		? "a note cannot look like a map or a category"
		: null;
}

/**
 * Why categories and their maps cannot be saved, in words for staff; null when
 * they can. The map names and missions: `poolMapsProblem`.
 */
export function multimodProblem(
	categories: readonly PoolCategory[],
	maps: readonly PoolMap[]
): string | null {
	if (categories.length > POOL_CATEGORIES_MAX) {
		return `A pool holds ${POOL_CATEGORIES_MAX} categories at most`;
	}
	const names = new Set<string>();
	const lower = new Set<string>();
	for (const category of categories) {
		const { name } = category;
		if (!(name && isPoolGroup(name))) {
			return `"${name}" is not a category name. ${POOL_GROUP_HINT}`;
		}
		if (lower.has(name.toLowerCase())) {
			return `The category ${name} is there twice`;
		}
		names.add(name);
		lower.add(name.toLowerCase());
		const problem = extrasProblem("category", category);
		if (problem) {
			return `Category ${name}: ${problem}`;
		}
	}
	for (const entry of maps) {
		if (entry.group && !names.has(entry.group)) {
			return `${entry.map} is in the category ${entry.group}, which the pool does not have`;
		}
		const problem = extrasProblem("map", entry);
		if (problem) {
			return `${poolEntryLabel(entry)}: ${problem}`;
		}
	}
	return null;
}

/** The categories the groups of a rotation pool become, one map each a vote. */
export const categoriesOf = (maps: readonly PoolMap[]): FullCategory[] =>
	[...new Set(maps.map(({ group }) => group).filter(Boolean))].map((name) => ({
		name,
		note: "",
		off: false,
		options: [{ key: "maps_invote", value: "1" }],
	}));

export interface MultimodImport {
	categories: FullCategory[];
	/** What the pool has no place for, to show to staff before the save. */
	dropped: string[];
	maps: FullMap[];
}

/** A note that fits; what does not is dropped with a word. */
function importNote(raw: string, label: string, dropped: string[]): string {
	const note = cleanNote(raw);
	if (note.length <= POOL_NOTE_MAX) {
		return note;
	}
	dropped.push(`The end of the note of ${label}`);
	return note.slice(0, POOL_NOTE_MAX).trim();
}

/** The maps of a category, each once: one that is on wins over one that is off. */
function importMaps(category: UmcCategory, dropped: string[]): FullMap[] {
	const byKey = new Map<string, FullMap>();
	for (const { map, note, off, options } of category.maps) {
		const entry: FullMap = {
			group: category.name,
			map,
			note: "",
			off,
			offMissions: [],
			options,
		};
		const label = poolEntryLabel(entry);
		entry.note = importNote(note, label, dropped);
		const key = poolEntryKey(entry);
		const before = byKey.get(key);
		if (before) {
			dropped.push(`${label}, a second time`);
		}
		if (!before || (before.off && !off)) {
			byKey.set(key, entry);
		}
	}
	return [...byKey.values()];
}

/** The pool a umc_mapcycle.txt makes. Names are checked by the save. */
export function poolFromUmc(text: string): MultimodImport {
	const file = parseUmc(text);
	const dropped = [...file.dropped];
	const categories: FullCategory[] = [];
	const maps: FullMap[] = [];
	const seen = new Set<string>();
	for (const category of file.categories) {
		const { name, note, off, options } = category;
		const key = name.toLowerCase();
		if (seen.has(key)) {
			dropped.push(`The category ${name}, a second time`);
			continue;
		}
		seen.add(key);
		categories.push({
			name,
			note: importNote(note, name, dropped),
			off,
			options,
		});
		maps.push(...importMaps(category, dropped));
	}
	return { categories, dropped, maps };
}

interface MultimodPool {
	categories?: readonly PoolCategory[];
	maps: readonly PoolMap[];
}

/**
 * The lines of umc_mapcycle.txt for a pool, the same ones a server gets. Maps
 * without a category are not in it: they are the server's mapcycle.txt.
 */
export function poolUmcLines({ categories, maps }: MultimodPool): string[] {
	const full = maps.map(fullPoolMap);
	return writeUmc(
		(categories ?? []).map((category) => {
			const { name, note, off, options } = fullCategory(category);
			return {
				maps: full
					.filter(({ group }) => group === name)
					.map((entry) => ({
						map: entry.map,
						note: entry.note,
						off: entry.off,
						options: entry.options,
					})),
				name,
				note,
				off,
				options,
			};
		})
	);
}
