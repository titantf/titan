// The board's filters as data: shared by the server page (address → filters →
// first page) and the client board (filters → API query → address). Plain
// module: no "use client", so the page can call these functions.
import type { TradePostSort } from "./types";

/** A filter value with the text its chip shows (an item, or a poster). */
export interface ItemRef {
	id: string;
	label: string;
}

export interface BoardFilters {
	fulfil: boolean;
	has: ItemRef | null;
	/** An item on either side (links from the item page). */
	item: ItemRef | null;
	q: string;
	quality: string;
	sort: TradePostSort;
	/** SteamID64 of one poster (links from a profile). */
	user: ItemRef | null;
	wants: ItemRef | null;
}

export const NO_FILTERS: BoardFilters = {
	fulfil: false,
	has: null,
	item: null,
	q: "",
	quality: "",
	sort: "bumped",
	user: null,
	wants: null,
};

export const hasFilters = (f: BoardFilters): boolean =>
	f.fulfil ||
	f.q.trim() !== "" ||
	f.quality !== "" ||
	Boolean(f.has || f.wants || f.item || f.user);

const REF_KEYS = ["has", "wants", "item", "user"] as const;
const OBJECT_ID_RE = /^[a-f0-9]{24}$/iu;
const STEAM_ID_RE = /^\d{17}$/u;

/** Filters → query of GET /api/market/posts (empty values left out). */
export function boardParams(f: BoardFilters): Record<string, string> {
	const params: Record<string, string> = {};
	const q = f.q.trim();
	if (q) {
		params.q = q;
	}
	if (f.quality) {
		params.quality = f.quality;
	}
	if (f.sort !== "bumped") {
		params.sort = f.sort;
	}
	if (f.fulfil) {
		params.fulfil = "1";
	}
	for (const key of REF_KEYS) {
		const ref = f[key];
		if (ref) {
			params[key] = ref.id;
		}
	}
	return params;
}

/** The filters as a page address, with the names the chips show. */
export function boardUrl(f: BoardFilters): string {
	const query = new URLSearchParams(boardParams(f));
	for (const key of REF_KEYS) {
		const ref = f[key];
		if (ref) {
			query.set(`${key}Name`, ref.label);
		}
	}
	const text = query.toString();
	return text ? `/market/posts?${text}` : "/market/posts";
}

type Search = Record<string, string | string[] | undefined>;

const one = (value: string | string[] | undefined): string =>
	(Array.isArray(value) ? value[0] : value) ?? "";

/** Page address → filters. Unknown or malformed values are dropped, never sent to the API. */
export function filtersFromSearch(
	search: Search,
	signedIn: boolean
): BoardFilters {
	const ref = (key: (typeof REF_KEYS)[number]): ItemRef | null => {
		const id = one(search[key]);
		const valid = key === "user" ? STEAM_ID_RE.test(id) : OBJECT_ID_RE.test(id);
		if (!valid) {
			return null;
		}
		const fallback = key === "user" ? "this player" : "one item";
		return { id, label: one(search[`${key}Name`]).slice(0, 80) || fallback };
	};
	return {
		// Only a signed-in player has an inventory to match against.
		fulfil: signedIn && one(search.fulfil) === "1",
		has: ref("has"),
		item: ref("item"),
		q: one(search.q).slice(0, 60),
		quality: one(search.quality).slice(0, 32),
		sort: one(search.sort) === "newest" ? "newest" : "bumped",
		user: ref("user"),
		wants: ref("wants"),
	};
}
