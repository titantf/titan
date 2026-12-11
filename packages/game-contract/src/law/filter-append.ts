// Copy-on-write appends the legacy parser builds `LawFilter` lists with: every
// call returns a new array or object, so a partly built filter is never
// mutated in place.

/** `list` with `value` appended (a new array; `undefined` starts one). */
export function appendTo<T>(list: T[] | undefined, value: T): T[] {
	return list ? [...list, value] : [value];
}

/** Copy of `set` with `value` appended to its `key` list. */
export function withAppended<K extends string, T>(
	set: Partial<Record<K, T[]>> | undefined,
	key: K,
	value: T
): Partial<Record<K, T[]>> {
	return { ...set, [key]: appendTo(set?.[key], value) };
}

/** Copy of an any/none set with `value` added to `none` when negated (`!NOT`), else to `any`. */
export const addToAnyNone = <T>(
	set: { any?: T[]; none?: T[] } | undefined,
	value: T,
	not: boolean
): { any?: T[]; none?: T[] } =>
	withAppended<"any" | "none", T>(set, not ? "none" : "any", value);
