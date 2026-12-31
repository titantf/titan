// The state of the Updates list and of the blog lives in the address:
// /updates?type=&year=&q=&sort=&page=, and /blog with the same but the label.
// Values the page does not know are dropped, so an old or edited link still
// opens a page.
import { pickOption } from "@hype/contracts/list-options";
import {
	DEFAULT_UPDATES_SORT,
	UPDATE_LABELS,
	UPDATES_QUERY_MAX,
	UPDATES_SORTS,
	type UpdateLabel,
	type UpdatesSort,
	updateLabel,
} from "@hype/contracts/updates-limits";
import type { Route } from "next";

/** What a list is narrowed to: the blog (its own page) or a label. */
export type HubType = "blog" | UpdateLabel;

export interface HubParams {
	page: number;
	q: string;
	/** Newest first when not given. */
	sort?: UpdatesSort;
	type?: HubType;
	year?: number;
}

/** What the page got in `searchParams` (repeated params: the first). */
export type RawHubParams = Record<string, string | string[] | undefined>;

const first = (value: string | string[] | undefined) =>
	Array.isArray(value) ? value[0] : value;

const PAGE_MAX = 10_000;
const YEAR_RE = /^\d{4}$/;
const PAGE_RE = /^\d{1,5}$/;

const labelOf = (value: string | undefined) =>
	UPDATE_LABELS.find((label) => label.value === value)?.value;

/** The list's state from its page (the blog has its own) and its query. */
export function readHubParams(raw: RawHubParams, blog = false): HubParams {
	const year = first(raw.year) ?? "";
	const page = first(raw.page) ?? "";
	return {
		page: PAGE_RE.test(page)
			? Math.min(Math.max(1, Number(page)), PAGE_MAX)
			: 1,
		q: (first(raw.q) ?? "").trim().slice(0, UPDATES_QUERY_MAX),
		sort: pickOption(first(raw.sort), UPDATES_SORTS, DEFAULT_UPDATES_SORT),
		type: blog ? "blog" : labelOf(first(raw.type)),
		year: YEAR_RE.test(year) ? Number(year) : undefined,
	};
}

/** The order in an address or a request: the default one is left out. */
const sortParam = (p: HubParams) =>
	p.sort && p.sort !== DEFAULT_UPDATES_SORT ? p.sort : undefined;

/** The list shows the oldest entry first (a search has its own order). */
export const oldestFirst = (p: HubParams) => p.sort === "oldest" && !p.q;

/** A page, year or label that may hold no entries at all. */
export const mayBeEmpty = (p: HubParams) =>
	p.page > 1 || p.year !== undefined || Boolean(p.type && p.type !== "blog");

/**
 * Not for search results: a search, the list the other way round, and a list
 * with nothing on it, such as a page past the last one (`shown`: how many
 * entries it has, when that was read).
 */
export const hubNoindex = (p: HubParams, shown?: number) =>
	Boolean(p.q) || oldestFirst(p) || shown === 0;

/**
 * The page's title in a tab, a search result and a shared link. Every label,
 * year and page has an address of its own, so its title names them:
 * "Updates (Promo, 2026, page 2)".
 */
export function hubTitle(title: string, p: HubParams): string {
	const parts = [
		p.type ? updateLabel(p.type) : null,
		p.year,
		p.page > 1 ? `page ${p.page}` : null,
	].filter(Boolean);
	return parts.length > 0 ? `${title} (${parts.join(", ")})` : title;
}

/** The API query of a hub state. */
export const hubQuery = (p: HubParams) => ({
	page: p.page > 1 ? p.page : undefined,
	q: p.q || undefined,
	sort: sortParam(p),
	type: p.type,
	year: p.year,
});

/**
 * The hub's address with some of its state changed. A new filter or search
 * starts on page 1 unless `page` is given.
 */
export function hubHref(
	p: HubParams,
	changes: Partial<Omit<HubParams, "type" | "year">> & {
		type?: UpdateLabel | null;
		year?: number | null;
	} = {}
): Route {
	const next = new URLSearchParams();
	const blog = p.type === "blog";
	const type = changes.type === undefined ? p.type : changes.type;
	const year = changes.year === undefined ? p.year : changes.year;
	const q = changes.q ?? p.q;
	const page = changes.page ?? (Object.keys(changes).length > 0 ? 1 : p.page);
	const sort = sortParam({ page, q, sort: changes.sort ?? p.sort });
	if (type && !blog) {
		next.set("type", type);
	}
	if (q) {
		next.set("q", q);
	}
	if (year) {
		next.set("year", String(year));
	}
	if (sort) {
		next.set("sort", sort);
	}
	if (page > 1) {
		next.set("page", String(page));
	}
	const qs = next.toString();
	const path = blog ? "/blog" : "/updates";
	return (qs ? `${path}?${qs}` : path) as Route;
}
