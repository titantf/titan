import type { Compare, ListOption } from "@hype/contracts/list-options";
import {
	byText,
	byValue,
	pickOption,
	sortRows,
} from "@hype/contracts/list-options";

/** What the blog and patch note cards share for ordering and filtering. */
export interface DatedCard {
	/** Patch notes only: the version, e.g. "2.1.9". */
	number?: string;
	publishedAt: string;
	title: string;
}

/** "best": the server's order of a search (title hits first, then newest). */
export type ContentSort = "best" | "newest" | "oldest" | "title" | "version";

/** The default order: best match while searching, else newest first. */
export const defaultContentSort = (searching: boolean): ContentSort =>
	searching ? "best" : "newest";

const SORT_OPTIONS: ListOption<ContentSort>[] = [
	{ label: "Best match", value: "best" },
	{ label: "Newest", value: "newest" },
	{ label: "Oldest", value: "oldest" },
	{ label: "Title A to Z", value: "title" },
	{ label: "Version, highest first", value: "version" },
];

const publishedAt = (c: DatedCard) => new Date(c.publishedAt);
const byVersionAsc = byText<DatedCard>((c) => c.number ?? "");

/** null keeps the server's order. */
const COMPARATORS: Record<ContentSort, Compare<DatedCard> | null> = {
	best: null,
	newest: byValue(publishedAt),
	oldest: byValue(publishedAt, true),
	title: byText((c) => c.title),
	version: (a, b) => byVersionAsc(b, a),
};

/**
 * The sorts a list offers: "Best match" only while searching, version only
 * where cards have one.
 */
export function contentSorts(
	withVersion: boolean,
	searching: boolean
): ListOption<ContentSort>[] {
	return SORT_OPTIONS.filter(
		(o) =>
			(withVersion || o.value !== "version") &&
			(searching || o.value !== "best")
	);
}

function yearOf(card: DatedCard): string {
	return String(new Date(card.publishedAt).getUTCFullYear());
}

const YEAR_RE = /^20\d{2}$/u;

/**
 * The year filter's choices, newest first: the years that have posts, plus
 * the asked year (`?year=`) when it looks like one, so a search that finds
 * nothing in the chosen year says so instead of quietly showing every year.
 */
export function yearOptions(
	cards: readonly DatedCard[],
	asked?: string
): ListOption[] {
	const years = new Set(cards.map(yearOf));
	if (asked && YEAR_RE.test(asked)) {
		years.add(asked);
	}
	return [...years]
		.sort((a, b) => b.localeCompare(a))
		.map((y) => ({ label: y, value: y }));
}

/** Cards of one year (or all when `year` is ""), in the order of `sort`. */
export function orderCards<T extends DatedCard>(
	cards: readonly T[],
	sort: ContentSort,
	year: string
): T[] {
	const kept = year ? cards.filter((c) => yearOf(c) === year) : [...cards];
	const compare = COMPARATORS[sort];
	return compare ? sortRows(kept, "by", { by: compare }) : kept;
}

/** The sort and year a page asked for, checked against what it offers. */
export function readContentParams(
	params: { sort?: string; year?: string },
	sorts: readonly ListOption<ContentSort>[],
	years: readonly ListOption[],
	searching: boolean
): { sort: ContentSort; year: string } {
	return {
		sort: pickOption(params.sort, sorts, defaultContentSort(searching)),
		year: pickOption(params.year, years, ""),
	};
}
