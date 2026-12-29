/**
 * How list searches read a query, shared by the server (what matches) and the
 * site (what gets highlighted): the distinct lower-case words of the first 64
 * characters, at most six. A row matches when every word appears somewhere in
 * it, in any order, as part of a word or whole ("chris" finds "Christmas").
 * No zod here: the site imports it.
 */

/** Longest query kept; longer input is cut (as in the global search). */
export const SEARCH_QUERY_MAX = 64;
const MAX_WORDS = 6;
const SPACE_RE = /\s+/;
const GAPS_RE = /\s+/gu;

/** The distinct lower-case words of a query. */
export function searchWords(q: string | null | undefined): string[] {
	const words = (q ?? "")
		.slice(0, SEARCH_QUERY_MAX)
		.toLowerCase()
		.split(SPACE_RE)
		.filter(Boolean);
	return [...new Set(words)].slice(0, MAX_WORDS);
}

/** Whether every word appears in `text` (case-insensitive). */
export function hasAllWords(text: string, words: readonly string[]): boolean {
	const lower = text.toLowerCase();
	return words.every((w) => lower.includes(w));
}

/**
 * Rows of an already loaded list that match `q` (every word somewhere in the
 * row's searchable text), in their order; all rows for an empty query.
 */
export function filterByWords<T>(
	rows: readonly T[],
	q: string | null | undefined,
	textOf: (row: T) => string
): T[] {
	const words = searchWords(q);
	return words.length === 0
		? [...rows]
		: rows.filter((row) => hasAllWords(textOf(row), words));
}

/** A piece of text and whether it is one of the searched words. */
export interface TextPart {
	hit: boolean;
	text: string;
}

/**
 * `text` cut into plain and matching parts, for highlighting. Overlapping
 * words and words with only a space between them merge into one hit; the
 * parts joined give back `text` unchanged.
 */
export function splitMatches(
	text: string,
	words: readonly string[]
): TextPart[] {
	const lower = text.toLowerCase();
	if (lower.length !== text.length || words.length === 0) {
		// A few letters change length in lower case ("İ"): no highlight then.
		return text ? [{ hit: false, text }] : [];
	}
	const marked = new Array<boolean>(text.length).fill(false);
	for (const word of words) {
		let at = lower.indexOf(word);
		while (word && at >= 0) {
			marked.fill(true, at, at + word.length);
			at = lower.indexOf(word, at + word.length);
		}
	}
	for (const gap of text.matchAll(GAPS_RE)) {
		const end = gap.index + gap[0].length;
		if (marked[gap.index - 1] && marked[end]) {
			marked.fill(true, gap.index, end);
		}
	}
	const parts: TextPart[] = [];
	for (let i = 0; i < text.length; i += 1) {
		const last = parts.at(-1);
		if (last && last.hit === marked[i]) {
			last.text += text[i];
		} else {
			parts.push({ hit: marked[i] ?? false, text: text[i] ?? "" });
		}
	}
	return parts;
}
