// Search inside the blog and patch note lists (and their global search
// sections), on the list search rules of ../core/list-search.ts: every word,
// any order, part of a word counts ("chris" finds "Christmas", "medic fix"
// finds a patch that mentions both). Both collections hold a few hundred posts
// at most, so a capped regex scan is cheap and finds words a `$text` phrase
// search would miss. This file adds what is particular to posts: the snippet
// that shows why a post matched.
import { excerpt } from "../../lib/sanitize";
import { hasAllWords, titleHitsFirst } from "../core/list-search";

/** Characters of context before the first hit in a snippet. */
const LEAD = 60;
const SNIPPET_LENGTH = 180;
/** Plain text read for a snippet: posts are short, this only bounds a huge one. */
const SNIPPET_SOURCE_MAX = 50_000;
const SPACES_RE = /\s+/gu;

/**
 * About a line of the post's plain text around the first word found, with
 * "…" where it was cut, or null when no word is in the text (the match was in
 * the title, the number, or in markup such as a link address).
 */
export function matchSnippet(
	markdown: string,
	words: readonly string[]
): string | null {
	const text = excerpt(markdown, SNIPPET_SOURCE_MAX).replace(SPACES_RE, " ");
	const lower = text.toLowerCase();
	const hits = words.map((w) => lower.indexOf(w)).filter((i) => i >= 0);
	if (hits.length === 0) {
		return null;
	}
	const first = Math.min(...hits);
	let start = Math.max(0, first - LEAD);
	if (start > 0) {
		// Start on a word, not halfway through one.
		const space = text.indexOf(" ", start);
		start = space >= 0 && space < first ? space + 1 : start;
	}
	const end = Math.min(text.length, start + SNIPPET_LENGTH);
	const body = text.slice(start, end).trim();
	return `${start > 0 ? "…" : ""}${body}${end < text.length ? "…" : ""}`;
}

/**
 * List cards for a search: title hits first (what a reader means most often),
 * then hits only in the text, each group in the list's order (newest first).
 * A text-only hit carries the snippet that shows why it matched. Without
 * words the rows map straight to cards.
 */
export function searchCards<R extends { content?: string }, C>(
	rows: readonly R[],
	words: readonly string[],
	titleOf: (row: R) => string,
	toCard: (row: R) => C
): (C & { snippet?: string })[] {
	type Card = C & { snippet?: string };
	const card = (r: R): Card => toCard(r) as Card;
	if (words.length === 0) {
		return rows.map(card);
	}
	return titleHitsFirst(rows, titleOf, words).map((r) => {
		const snippet = hasAllWords(titleOf(r), words)
			? null
			: matchSnippet(r.content ?? "", words);
		return snippet ? { ...card(r), snippet } : card(r);
	});
}

/** "2.1.99 Halloween": what a reader takes as a patch's title. */
export const patchLabel = (p: { number?: string; title?: string }): string =>
	`${p.number ?? ""} ${p.title ?? ""}`;
