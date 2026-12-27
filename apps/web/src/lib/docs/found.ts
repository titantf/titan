/**
 * The docs' own search as one group of the site search (#819): a result per
 * page, opened at the heading or sentence that matched. Pure, safe for
 * client components.
 */
import { foldText, MATCH, matchScore } from "@hype/contracts/search-rank";

import { askedFor } from "../search-question";
import type { DocsSearchHit } from "./shared";

export interface DocsResult {
	/** The heading or sentence that matched, when the title did not. */
	description?: string;
	href: string;
	id: string;
	score: number;
	title: string;
}

/** Docs pages listed for one search. */
export const DOCS_RESULTS_MAX = 5;
/** A page of the site wins from the docs page about it. */
const DOCS_COST = 6;
const HEADING_COST = 16;
/** The words are on the page, but not in one place of it. */
const SPREAD_COST = 2;
/** Made from the code: its headings are names of functions, not of topics. */
const REFERENCE = /^\/docs\/(?:api|developer)(?:\/|$)/;
const PLURAL = /s$/;

const pageOf = (url: string) => url.split("#", 1)[0] ?? url;

/** How many of the words are in a text. A short one must start a word there. */
function wordsIn(words: readonly string[], text: string): Set<string> {
	const folded = ` ${foldText(text)}`;
	return new Set(
		words.filter((word) =>
			folded.includes(word.length < 4 ? ` ${word}` : word.replace(PLURAL, ""))
		)
	);
}

/**
 * One result per docs page, best first. The index also finds pages with only
 * some of the words ("Freddy Krueger" for "Freddy Fazbear"): those are left
 * out, unless a title or heading fits by itself (#2919).
 */
export function docsResults(
	query: string,
	hits: readonly DocsSearchHit[],
	limit = DOCS_RESULTS_MAX
): DocsResult[] {
	const titles = new Map(
		hits.flatMap((hit) =>
			hit.type === "page" ? [[pageOf(hit.url), hit.content] as const] : []
		)
	);
	const asked = askedFor(query);
	const words = foldText(asked).split(" ").filter(Boolean);
	const nameScore = (name: string) =>
		Math.max(matchScore(query, name), matchScore(asked, name));
	/** The words each page has anywhere in what was found of it. */
	const onPage = new Map<string, Set<string>>();
	for (const hit of hits) {
		const page = pageOf(hit.url);
		const held = onPage.get(page) ?? new Set();
		for (const word of wordsIn(words, hit.content)) {
			held.add(word);
		}
		onPage.set(page, held);
	}
	const textScore = (page: string, content: string) => {
		if ((onPage.get(page)?.size ?? 0) < words.length) {
			return 0;
		}
		return wordsIn(words, content).size === words.length
			? MATCH.text
			: MATCH.text - SPREAD_COST;
	};
	const best = new Map<string, DocsResult>();
	for (const hit of hits) {
		const page = pageOf(hit.url);
		const title = titles.get(page);
		if (!title) {
			continue;
		}
		const named = nameScore(hit.content);
		const result: DocsResult =
			hit.type === "page"
				? {
						href: page,
						id: page,
						score: named > 0 ? named - DOCS_COST : 0,
						title,
					}
				: {
						description: hit.content,
						href: hit.url,
						id: page,
						score:
							hit.type === "heading" && named > 0 && !REFERENCE.test(page)
								? Math.max(MATCH.text, named - HEADING_COST)
								: textScore(page, hit.content),
						title,
					};
		const held = best.get(page);
		if (!held || result.score > held.score) {
			best.set(page, result);
		}
	}
	return [...best.values()]
		.filter((result) => result.score > 0)
		.sort((a, b) => b.score - a.score)
		.slice(0, limit);
}
