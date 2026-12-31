// Two staff members on one form: a save names the values it started from, and
// is refused when it would replace a value the writer never saw. Used by the
// Item Editor, the daily deals, the daily drop and the shop bundles (#5795,
// #5850).

/** What a write does to one stored value. */
export interface ValueChange {
	after: unknown;
	before: unknown;
	field: string;
}

/** Longest value a refusal repeats; a longer one is only named. */
const VALUE_SHOWN_MAX = 40;

const plain = (value: unknown): string =>
	JSON.stringify(
		Array.isArray(value)
			? value.map((one) => JSON.stringify(one)).sort()
			: value
	);

/** The same value; the order of a list says nothing. */
export const sameValue = (a: unknown, b: unknown): boolean =>
	plain(a) === plain(b);

/**
 * The changes that would replace a value the writer never saw. `seen`: what
 * the writer had before them; a field it does not name is not checked.
 */
export function unseenOf<C extends ValueChange>(
	changes: readonly C[],
	seen: object,
	same: (
		field: C["field"],
		stored: C["before"],
		seen: C["before"]
	) => boolean = (_field, stored, value) => sameValue(stored, value)
): C[] {
	const values = seen as Record<string, C["before"] | undefined>;
	return changes.filter(({ before, field }) => {
		const value = values[field];
		return value !== undefined && !same(field, before, value);
	});
}

/** "Price is now 7.00", or "Description is different now" for a long value. */
export const nowText = (label: string, value: string): string =>
	value.length <= VALUE_SHOWN_MAX
		? `${label} is now ${value}`
		: `${label} is different now`;

/** `what`: "This item changed after you opened it"; `now`: see nowText. */
export const changedMeanwhileText = (
	what: string,
	now: readonly string[]
): string =>
	`${what}: ${now.join(", ")}. Nothing was saved. Check your changes and save again.`;
