// What an edit by staff changed, in words for its row in the staff log.

/** A longer text is named, not quoted. */
const QUOTED_MAX = 100;

function words(value: unknown): string {
	if (Array.isArray(value)) {
		return value.map(words).join(", ");
	}
	return value instanceof Date ? value.toISOString() : String(value ?? "");
}

/**
 * ` (title: A -> B; description: changed)`: the fields of `after` that differ
 * from `before`, or "" when none does. A field an old row lacks counts as
 * empty, off or 0.
 */
export function fieldChanges(before: object, after: object): string {
	const old = new Map<string, unknown>(Object.entries(before));
	const changes: string[] = [];
	for (const [field, value] of Object.entries(after)) {
		const was = old.get(field);
		const [from, to] = [words(was), words(value)];
		if (from === to || !(was || value)) {
			continue;
		}
		changes.push(
			from.length > QUOTED_MAX || to.length > QUOTED_MAX
				? `${field}: changed`
				: `${field}: ${from || "none"} -> ${to || "none"}`
		);
	}
	return changes.length > 0 ? ` (${changes.join("; ")})` : "";
}
