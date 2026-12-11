/**
 * Sort and filter choices of a list page, shared by the server (which choice
 * a request asked for) and the site (the controls and their labels). A choice
 * lives in the URL as a plain value (`?sort=newest`, `?status=open`); anything
 * not on the page's list falls back to its default, so an old or edited link
 * never breaks the page. No zod here: the site imports it.
 */

/** One choice of a sort or filter control. */
export interface ListOption<V extends string = string> {
	label: string;
	value: V;
}

/** The values of an option list, as a tuple (for `z.enum` and the params). */
export const optionValues = <V extends string>(
	options: readonly ListOption<V>[]
): [V, ...V[]] => options.map((o) => o.value) as [V, ...V[]];

/** `value` when it is one of `options`, else `fallback`. */
export function pickOption<V extends string>(
	value: string | null | undefined,
	options: readonly ListOption<V>[],
	fallback: V
): V {
	const hit = options.find((o) => o.value === value);
	return hit ? hit.value : fallback;
}

/** One filter (`?status=open`): its value when known, else undefined (no filter). */
export function pickFilter<V extends string>(
	value: string | null | undefined,
	options: readonly ListOption<V>[]
): V | undefined {
	return options.find((o) => o.value === value)?.value;
}

/**
 * The known values of a comma list (`?types=a,b`), in the order of `options`,
 * without repeats. Unknown values are dropped; empty means "no filter".
 */
export function pickOptions<V extends string>(
	value: string | null | undefined,
	options: readonly ListOption<V>[]
): V[] {
	const asked = new Set((value ?? "").split(",").map((v) => v.trim()));
	return options.filter((o) => asked.has(o.value)).map((o) => o.value);
}

/** Order of two rows: negative when `a` comes first. */
export type Compare<T> = (a: T, b: T) => number;

/** Ascending by text (case and accent insensitive, numbers in number order). */
export function byText<T>(textOf: (row: T) => string): Compare<T> {
	const collator = new Intl.Collator("en", {
		numeric: true,
		sensitivity: "base",
	});
	return (a, b) => collator.compare(textOf(a), textOf(b));
}

/**
 * By a number or date, highest or newest first unless `ascending`. Rows
 * without a value go last in both directions.
 */
export function byValue<T>(
	pick: (row: T) => number | Date | null | undefined,
	ascending = false
): Compare<T> {
	const missing = (v: unknown) => (v === null || v === undefined ? 1 : 0);
	return (a, b) => {
		const x = pick(a);
		const y = pick(b);
		if (x === null || x === undefined || y === null || y === undefined) {
			return missing(x) - missing(y);
		}
		const diff = Number(x) - Number(y);
		return ascending ? diff : -diff;
	};
}

/** Rows ordered by the comparator of `key`; ties keep their loaded order. */
export function sortRows<T, K extends string>(
	rows: readonly T[],
	key: K,
	comparators: Readonly<Record<K, Compare<T>>>
): T[] {
	const compare = comparators[key];
	return rows
		.map((row, index) => ({ index, row }))
		.sort((a, b) => compare(a.row, b.row) || a.index - b.index)
		.map((e) => e.row);
}
