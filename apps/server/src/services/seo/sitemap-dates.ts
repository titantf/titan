// Date helpers shared by the sitemap listings.
import { dateOrNull } from "@hype/db/lib/created-at";

/**
 * The latest of the given dates, or null when none is set. The import's
 * "not known" (1 January 1970) is no date.
 */
export function newestDate(
	...dates: readonly (Date | null | undefined)[]
): Date | null {
	let newest: Date | null = null;
	for (const value of dates) {
		const date = dateOrNull(value);
		if (date && (!newest || date > newest)) {
			newest = date;
		}
	}
	return newest;
}
