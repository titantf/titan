/** Next.js page `searchParams` after awaiting them. */
export type PageSearchParams = Record<string, string | string[] | undefined>;

/**
 * The list search words of a page (`?q=`, or another key), "" when absent. A
 * repeated key (`?q=a&q=b`) keeps the first value, as the search box does.
 */
export function searchQueryOf(params: PageSearchParams, key = "q"): string {
	const value = params[key];
	const first = Array.isArray(value) ? value[0] : value;
	return (first ?? "").trim();
}

/** The address's own query (`?a=1&b=2`, or ""), for the page it moved to. */
export function wholeQueryOf(params: PageSearchParams): string {
	const query = new URLSearchParams();
	for (const [key, value] of Object.entries(params)) {
		for (const one of [value ?? []].flat()) {
			query.append(key, one);
		}
	}
	const text = query.toString();
	return text ? `?${text}` : "";
}

/** The first half of a sign that takes two places (an emoji), at the end. */
const HALF_SIGN = /[\uD800-\uDBFF]$/;

/**
 * The first `max` places of the search words. An emoji the end falls on goes
 * whole: half of one cannot stand in an address, and the page fails on it.
 */
export const cutWords = (words: string, max: number): string =>
	words.slice(0, max).replace(HALF_SIGN, "");

/** The first value of a page param ("" when absent). */
export function paramOf(params: PageSearchParams, key: string): string {
	const value = params[key];
	return (Array.isArray(value) ? value[0] : value) ?? "";
}

/**
 * `path` with the given list params (search, sort, filters, page or cursor);
 * empty values are left out, so the plain list keeps its plain link.
 */
export function listHref<P extends string>(
	path: P,
	params: Readonly<Record<string, string | number | null | undefined>>
): P {
	const qs = new URLSearchParams();
	for (const [key, value] of Object.entries(params)) {
		if (value !== null && value !== undefined && value !== "") {
			qs.set(key, String(value));
		}
	}
	const query = qs.toString();
	return (query ? `${path}?${query}` : path) as P;
}
