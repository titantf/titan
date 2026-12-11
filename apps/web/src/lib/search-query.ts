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
