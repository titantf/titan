/** More names than this say less than "some parts of the site". */
const NAMED_MAX = 3;
const NAMES = new Intl.ListFormat("en-GB");

/** What the viewer reads when parts of the site could not be searched. */
export const missedText = (missed: readonly string[]): string =>
	missed.length > NAMED_MAX
		? "Some parts of the site could not be searched just now, so results may be missing."
		: `Could not search ${NAMES.format(missed)} just now, so results may be missing.`;

/**
 * What a search box tells a screen reader about its results (#2172).
 * `count` is null while something still searches.
 */
export function searchStatus(
	count: number | null,
	failed = false,
	missed: readonly string[] = []
): string {
	if (count === null) {
		return "Searching…";
	}
	const found = count === 1 ? "1 result" : `${count} results`;
	if (failed) {
		return `The search is not answering right now. Pages and settings only: ${found}.`;
	}
	if (missed.length > 0) {
		return `${count === 0 ? "Nothing found" : found}. ${missedText(missed)}`;
	}
	return count === 0 ? "Nothing matches." : `${found}.`;
}

/**
 * The search's live region. It stays on the page while the search is open and
 * only its text changes: one that comes and goes with its text is not read.
 * Everybody else sees the same in the list itself.
 */
export function SearchStatus({
	failed,
	groups,
	missed,
	more = 0,
	searching,
	typed,
}: {
	failed?: boolean;
	groups: readonly { items: readonly unknown[] }[];
	/** The parts that could not be searched. */
	missed?: readonly string[];
	/** Rows found outside the groups; null while those are still searched. */
	more?: number | null;
	searching: boolean;
	/** Whether there are words to search for. */
	typed: boolean;
}) {
	const count =
		searching || more === null
			? null
			: groups.reduce((sum, group) => sum + group.items.length, more);
	return (
		<p className="sr-only" role="status">
			{typed ? searchStatus(count, failed, missed) : ""}
		</p>
	);
}
