// Blog and Patch notes sections of the global search (navbar search, command
// palette, /search). Same matching as the list pages (./content-search.ts):
// every word, any order, part of a word counts; title hits first.
import { BlogPostModel, PatchModel } from "@hype/db";
import { searchWords, titleHitsFirst, wordsFilter } from "../core/list-search";
import type { SearchResult } from "../core/search";
import { SEARCH_MAX_TIME_MS } from "../core/text-search";
import { PUBLISHED } from "./content-common";
import { patchLabel } from "./content-search";

const day = (d?: Date) => (d ? d.toISOString().slice(0, 10) : undefined);

/** Candidates read per section before title hits are moved up. */
const POOL = 25;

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
		description: day(b.publishedAt),
		href: `/blog/${String(b._id)}`,
		id: String(b._id),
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
		description: day(p.publishedAt),
		href: `/patches/${encodeURIComponent(p.number)}`,
		id: String(p._id),
		title: p.title ? `Patch ${p.number}: ${p.title}` : `Patch ${p.number}`,
	}));
}
