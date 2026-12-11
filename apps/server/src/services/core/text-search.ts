// Index-bounded building blocks for public search (navbar search, @mention
// autocomplete, forum search). Unanchored case-insensitive regexes cannot use
// an index range, so every anonymous keystroke used to scan whole
// collections; these helpers keep each lookup inside an index range, cap its
// run time, and cap how many searches run at once.
import { DomainError } from "@hype/contracts/errors";

/** Upper bound for one search query on the server (partial results after). */
export const SEARCH_MAX_TIME_MS = 250;

/** How many letters of the term are expanded into case variants (≤ 2^n ranges). */
const CASE_VARIANT_CHARS = 3;

const escapeText = (text: string): string =>
	text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

/** Next code point after `cp` that is not a surrogate (null at the end of Unicode). */
function nextCodePoint(cp: number): number | null {
	let next = cp + 1;
	if (next >= 0xd8_00 && next <= 0xdf_ff) {
		next = 0xe0_00;
	}
	return next > 0x10_ff_ff ? null : next;
}

/**
 * Case-insensitive "starts with `term`" on a field with an ordinary (binary,
 * no collation) index. The first letters are expanded into their case
 * variants, each a tight `[prefix, prefix′)` index range, and the full
 * case-insensitive regex filters inside those ranges — so the scan reads only
 * keys that already start with a case variant of the term.
 */
export function caseInsensitivePrefix(
	field: string,
	term: string
): Record<string, unknown> {
	const chars = Array.from(term);
	const head = chars.slice(0, CASE_VARIANT_CHARS);
	let prefixes = [""];
	for (const ch of head) {
		const lower = ch.toLowerCase();
		const upper = ch.toUpperCase();
		const variants = new Set([ch]);
		// Only 1:1 case mappings keep the prefix a plain string range.
		if (Array.from(lower).length === 1) {
			variants.add(lower);
		}
		if (Array.from(upper).length === 1) {
			variants.add(upper);
		}
		prefixes = prefixes.flatMap((p) => [...variants].map((v) => p + v));
	}
	const regex = { $options: "i", $regex: `^${escapeText(term)}` };
	return {
		$or: prefixes.map((prefix) => {
			const cps = Array.from(prefix);
			const last = cps.pop() ?? "";
			const next = nextCodePoint(last.codePointAt(0) ?? 0);
			const range: Record<string, unknown> = { $gte: prefix, ...regex };
			if (next !== null) {
				range.$lt = cps.join("") + String.fromCodePoint(next);
			}
			return { [field]: range };
		}),
	};
}

/** The collation of case-insensitive unique handles (Profile.username, customUrl). */
export const CASE_INSENSITIVE = { locale: "en", strength: 2 } as const;

/**
 * "starts with `term`" on a field whose index uses CASE_INSENSITIVE: under
 * that collation `[term, term + U+FFFF)` is exactly the case-insensitive
 * prefix range (ICU gives U+FFFF the highest weight). Run the query with
 * `.collation(CASE_INSENSITIVE)`.
 */
export function collatedPrefix(term: string): Record<string, unknown> {
	return {
		$gte: term,
		$lt: `${term}￿`,
		$options: "i",
		$regex: `^${escapeText(term)}`,
	};
}

/**
 * `$text` phrase search for `term` (case-insensitive, whole words; the phrase
 * must appear as typed). Needs a text index with `default_language: "none"`.
 */
export function phraseSearch(term: string): { $search: string } {
	const phrase = term.replaceAll('"', " ").replace(/\s+/gu, " ").trim();
	return { $search: `"${phrase}"` };
}

/** Concurrent public searches per process; more get 503 SEARCH_BUSY. */
export const SEARCH_CONCURRENCY = 16;

/** 503 + Retry-After (rendered by the global onError). */
export class SearchBusy extends DomainError {
	readonly retryAfterSeconds = 1;
	constructor(options?: { cause?: unknown }) {
		super(
			503,
			"SEARCH_BUSY",
			"Search is busy right now. Please try again in a moment.",
			undefined,
			options
		);
		this.name = "SearchBusy";
	}
}

let running = 0;

/** Number of searches in flight (tests). */
export const searchesRunning = (): number => running;

/**
 * Run a public search under the process-wide concurrency cap. Search is
 * anonymous and the per-IP limits are per process; this bounds the database
 * work a burst from many addresses can start.
 */
export async function withSearchSlot<T>(
	fn: () => Promise<T>,
	limit = SEARCH_CONCURRENCY
): Promise<T> {
	if (running >= limit) {
		throw new SearchBusy();
	}
	running += 1;
	try {
		return await fn();
	} finally {
		running -= 1;
	}
}
