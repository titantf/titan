// Search sections found by name (#819): guilds, maps, items, events and the
// rest of what has a page of its own. Each source reads its names once per
// few minutes and every search ranks them in memory, so a letter typed costs
// no query, a typo still finds its page and two letters are enough.
import {
	type FoldedName,
	foldName,
	MATCH,
	rankByName,
} from "@hype/contracts/search-rank";

import { cached, STALE_MS } from "../stats/cache";
import { registerSearchProvider, type SearchResult } from "./search";

/** Something with a name and a page. */
export interface NamedRow {
	description?: string | undefined;
	href: string;
	id: string;
	image?: string | undefined;
	/** Items: the rarity and type, for the item tile. */
	item?: { quality: string; type: string };
	/** Other words that find it: a map's file name, a guild's tag. */
	keywords?: string[];
	name: string;
}

export interface NameSource {
	/**
	 * What its matches lose against a page of the site that fits as well: the
	 * more there are of something, the more often one has a common word for a
	 * name.
	 */
	cost: number;
	key: string;
	limit?: number;
	/** Every row anybody may see, the ones to show first among equals first. */
	load: () => Promise<NamedRow[]>;
	order: number;
	title: string;
	ttlMs?: number;
	/** Words typed like this mean this section: its matches win from all others. */
	typedAs?: RegExp;
	/** Whether this viewer may see the section at all (null: signed out). */
	visible?: (viewerId: string | null) => Promise<boolean>;
}

/** What a match gains in the section its words are typed for. */
const TYPED_FOR = 10;

/** Cache keys of the names (`clearCache(SEARCH_NAMES_CACHE)` drops them all). */
export const SEARCH_NAMES_CACHE = "search:names:";
const NAMES_TTL_MS = 5 * 60_000;
const LIMIT = 5;

type FoldedRow = NamedRow & { folded: FoldedName };

const foldedOf = (row: FoldedRow) => row.folded;

/** A name's score once its section's cost is off; a match is never nothing. */
export const scoreLess = (score: number, cost: number): number =>
	Math.max(MATCH.text, score - cost);

/**
 * Finds the rows of a source by name; nothing typed lists its first ones.
 * For a list the global search does not have a section for (#1757).
 */
export function nameSearch(
	source: Pick<NameSource, "cost" | "key" | "load" | "ttlMs" | "typedAs">
): (q: string, max: number) => Promise<SearchResult[]> {
	const { cost, key, load, typedAs } = source;
	const names = () =>
		cached(
			`${SEARCH_NAMES_CACHE}${key}`,
			source.ttlMs ?? NAMES_TTL_MS,
			async (): Promise<FoldedRow[]> =>
				(await load())
					.filter((row) => row.name)
					.map((row) => ({ ...row, folded: foldName(row.name, row.keywords) })),
			STALE_MS
		);
	return async (q, max) => {
		const rows = await names();
		const ranked = q.trim()
			? rankByName(rows, q, foldedOf, max)
			: rows.slice(0, max).map((row) => ({ row, score: MATCH.text }));
		const lost = typedAs?.test(q.trim()) ? -TYPED_FOR : cost;
		return ranked.map(
			({ row, score }): SearchResult => ({
				...(row.description ? { description: row.description } : {}),
				href: row.href,
				id: row.id,
				...(row.image ? { image: row.image } : {}),
				...(row.item ? { item: row.item } : {}),
				score: scoreLess(score, lost),
				title: row.name,
			})
		);
	};
}

export function registerNameSource(source: NameSource): void {
	const { key, limit = LIMIT, order, title, visible } = source;
	const search = nameSearch(source);
	registerSearchProvider({
		key,
		limit,
		order,
		search: async (q, max, viewerId) =>
			visible && !(await visible(viewerId)) ? [] : search(q, max),
		title,
	});
}

const DAY = new Intl.DateTimeFormat("en-US", {
	day: "numeric",
	month: "short",
	timeZone: "UTC",
	year: "numeric",
});

/** "Dec 24, 2026": the day under a found event, post, patch or vote. */
export const dayOf = (date: Date | null | undefined): string | undefined =>
	date ? DAY.format(date) : undefined;
