/**
 * Docs pages by their title in the docs search (#2323). The index only knows
 * words as they are written; a title is also found with a slip of the finger
 * ("setings", "inventry").
 */
import {
	type FoldedName,
	foldName,
	MATCH,
	rankByName,
} from "@hype/contracts/search-rank";

import type { DocsSearchHit } from "./shared";

/** Pages added to one search. */
const NAMED_MAX = 3;

export interface NamedPage {
	name: FoldedName;
	title: string;
	url: string;
}

export const namedPage = (title: string, url: string): NamedPage => ({
	name: foldName(title),
	title,
	url,
});

/** The hits, and first the pages named like the words that are not among them. */
export function withNamedPages(
	query: string,
	hits: readonly DocsSearchHit[],
	pages: readonly NamedPage[]
): DocsSearchHit[] {
	const found = new Set(hits.map(({ url }) => url.split("#", 1)[0]));
	return [
		...rankByName(pages, query, ({ name }) => name, NAMED_MAX)
			.filter(
				({ row, score }) => score >= MATCH.typo - 1 && !found.has(row.url)
			)
			.map(
				({ row }): DocsSearchHit => ({
					content: row.title,
					id: `title:${row.url}`,
					type: "page",
					url: row.url,
				})
			),
		...hits,
	];
}
