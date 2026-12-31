// Blog and Patch notes sections of the global search (navbar search, command
// palette, /search). Same matching as the list pages (./content-search.ts):
// every word, any order, part of a word counts; title hits first.
import { matchScore } from "@hype/contracts/search-rank";
import { BlogPostModel, PatchModel } from "@hype/db";
import { searchWords, titleHitsFirst, wordsFilter } from "../core/list-search";
import type { SearchResult } from "../core/search";
import { dayOf, scoreLess } from "../core/search-names";
import { SEARCH_MAX_TIME_MS } from "../core/text-search";
import { PUBLISHED } from "./content-common";
import { patchLabel } from "./content-search";

/** Candidates read per section before title hits are moved up. */
const POOL = 25;

/** What a post's title gives way to a page of the site named alike. */
const NEWS_COST = 6;
/** Old patch notes are named after what the site has today. */
const PATCH_COST = 30;

export async function searchBlogPosts(
	q: string,
	limit: number
): Promise<SearchResult[]> {
	const words = searchWords(q);
	const rows = await BlogPostModel.find({
		...PUBLISHED,
		...wordsFilter(words, ["title", "content"]),
	})
		.sort("-publishedAt -_id")
		.limit(POOL)
		.maxTimeMS(SEARCH_MAX_TIME_MS)
		.select("title publishedAt")
		.lean();
	const top = titleHitsFirst(rows, (b) => b.title ?? "", words);
	return top.slice(0, limit).map((b) => ({
		description: dayOf(b.publishedAt),
		href: `/blog/${String(b._id)}`,
		id: String(b._id),
		score: scoreLess(matchScore(q, b.title ?? ""), NEWS_COST),
		title: b.title ?? "",
	}));
}

export async function searchPatchNotes(
	q: string,
	limit: number
): Promise<SearchResult[]> {
	const words = searchWords(q);
	const rows = await PatchModel.find({
		...PUBLISHED,
		...wordsFilter(words, ["number", "title", "content"]),
	})
		.sort("-publishedAt -_id")
		.limit(POOL)
		.maxTimeMS(SEARCH_MAX_TIME_MS)
		.select("number title publishedAt")
		.lean();
	const top = titleHitsFirst(rows, patchLabel, words);
	return top.slice(0, limit).map((p) => ({
		description: dayOf(p.publishedAt),
		href: `/patches/${encodeURIComponent(p.number)}`,
		id: String(p._id),
		score: scoreLess(matchScore(q, p.title ?? "", [p.number]), PATCH_COST),
		title: p.title ? `Patch ${p.number}: ${p.title}` : `Patch ${p.number}`,
	}));
}
