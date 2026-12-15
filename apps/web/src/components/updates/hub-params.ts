// The /updates hub's state lives in its URL (?type=&year=&q=&page=), so every
// filter, search and page has an address of its own. Values the hub does not
// know are dropped, so an old or edited link still opens a page.
import {
	UPDATE_TYPES,
	UPDATES_QUERY_MAX,
	type UpdateType,
} from "@hype/contracts/updates-limits";
import type { Route } from "next";

export interface HubParams {
	page: number;
	q: string;
	type?: UpdateType;
	year?: number;
}

/** What the page got in `searchParams` (repeated params: the first). */
export type RawHubParams = Record<string, string | string[] | undefined>;

const first = (value: string | string[] | undefined) =>
	Array.isArray(value) ? value[0] : value;

const PAGE_MAX = 10_000;
const YEAR_RE = /^\d{4}$/;
const PAGE_RE = /^\d{1,5}$/;

/** The hub's state from its URL. */
export function readHubParams(raw: RawHubParams): HubParams {
	const type = first(raw.type);
	const year = first(raw.year) ?? "";
	const page = first(raw.page) ?? "";
	return {
		page: PAGE_RE.test(page)
			? Math.min(Math.max(1, Number(page)), PAGE_MAX)
			: 1,
		q: (first(raw.q) ?? "").trim().slice(0, UPDATES_QUERY_MAX),
		type: UPDATE_TYPES.find((t) => t === type),
		year: YEAR_RE.test(year) ? Number(year) : undefined,
	};
}

/** The API query of a hub state. */
export const hubQuery = (p: HubParams) => ({
	page: p.page > 1 ? p.page : undefined,
	q: p.q || undefined,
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
		type?: UpdateType | null;
		year?: number | null;
	} = {}
): Route {
	const next = new URLSearchParams();
	const type = changes.type === undefined ? p.type : changes.type;
	const year = changes.year === undefined ? p.year : changes.year;
	const q = changes.q ?? p.q;
	const page = changes.page ?? (Object.keys(changes).length > 0 ? 1 : p.page);
	if (q) {
		next.set("q", q);
	}
	if (type) {
		next.set("type", type);
	}
	if (year) {
		next.set("year", String(year));
	}
	if (page > 1) {
		next.set("page", String(page));
	}
	const qs = next.toString();
	return (qs ? `/updates?${qs}` : "/updates") as Route;
}
