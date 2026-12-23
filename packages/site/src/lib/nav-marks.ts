// Which counter each sidebar entry carries (#1559): an entry counts its own
// page and every page under it, so a shut group still shows its sum.
import { NEWS_HREF, type News } from "@hype/contracts/whats-new";

export interface Mark {
	/** Something waits to be claimed: "!" instead of the number. */
	claim: boolean;
	count: number;
}

export const NO_MARK: Mark = { claim: false, count: 0 };

export interface MarkedEntry {
	children?: readonly MarkedEntry[];
	href: string;
	pages?: readonly MarkedEntry[];
}

const hrefsOf = (entry: MarkedEntry): string[] => [
	entry.href,
	...[...(entry.children ?? []), ...(entry.pages ?? [])].flatMap(hrefsOf),
];

/** The mark of each page: the sections' news, and your new items (#226). */
export function marksByHref(
	news: News | undefined,
	newItems: number
): ReadonlyMap<string, Mark> {
	const marks = new Map<string, Mark>();
	// Several sections can live on one page (offers, answers and sales).
	for (const { claim, count, id } of news?.sections ?? []) {
		const before = marks.get(NEWS_HREF[id]) ?? NO_MARK;
		marks.set(NEWS_HREF[id], {
			claim: before.claim || claim,
			count: before.count + count,
		});
	}
	if (newItems > 0) {
		marks.set("/inventory", { claim: false, count: newItems });
	}
	return marks;
}

/** One mark for several entries; a page listed twice counts once. */
export function sumMarks(
	entries: readonly MarkedEntry[],
	marks: ReadonlyMap<string, Mark>
): Mark {
	let sum = NO_MARK;
	for (const href of new Set(entries.flatMap(hrefsOf))) {
		const mark = marks.get(href);
		if (mark) {
			sum = {
				claim: sum.claim || mark.claim,
				count: sum.count + mark.count,
			};
		}
	}
	return sum;
}
