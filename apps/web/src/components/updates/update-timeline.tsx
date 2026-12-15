import type { UpdateCard as Card } from "@hype/contracts/updates";

import { countLabel } from "@/lib/format";

import { UpdateCard } from "./update-card";

/** Cards whose cover loads eagerly (the first screen). */
const EAGER = 3;

interface YearGroup {
	items: Card[];
	/** Place of the group's first card on the page. */
	start: number;
	year: number;
}

/** Cards of one page by UTC year, in the order the API sent them. */
function byYear(items: readonly Card[]): YearGroup[] {
	const groups: YearGroup[] = [];
	for (const [index, item] of items.entries()) {
		const year = new Date(item.date).getUTCFullYear();
		const last = groups.at(-1);
		if (last?.year === year) {
			last.items.push(item);
		} else {
			groups.push({ items: [item], start: index, year });
		}
	}
	return groups;
}

/**
 * The timeline, newest first, under a large year heading with that year's
 * count. A search lists by relevance, so its results stay in one list
 * without year headings (each date stub shows its year instead).
 */
export function UpdateTimeline({
	items,
	noun = ["update", "updates"],
	words,
	yearCounts,
}: {
	items: readonly Card[];
	/** What a year's count counts ("24 patch notes" under that type). */
	noun?: readonly [string, string];
	words: readonly string[];
	/** Entries per year (of the chosen type, when one is chosen). */
	yearCounts?: ReadonlyMap<number, number>;
}) {
	if (words.length > 0) {
		return (
			<section aria-label="Results" className="space-y-2.5">
				<h2 className="sr-only">Results</h2>
				<ol className="space-y-2.5">
					{items.map((item, index) => (
						<li key={item.id}>
							<UpdateCard
								item={item}
								priority={index < EAGER}
								showYear
								words={words}
							/>
						</li>
					))}
				</ol>
			</section>
		);
	}
	return (
		<div className="space-y-10">
			{byYear(items).map((group) => {
				const count = yearCounts?.get(group.year);
				return (
					<section
						aria-labelledby={`updates-year-${group.year}`}
						className="upd-year space-y-3.5"
						id={`y${group.year}`}
						key={group.year}
					>
						<div className="upd-year-head">
							<h2 className="upd-year-num" id={`updates-year-${group.year}`}>
								{group.year}
							</h2>
							{count ? (
								<p className="text-muted-foreground text-sm">
									{countLabel(count, noun[0], noun[1])}
								</p>
							) : null}
						</div>
						<ol className="space-y-2.5">
							{group.items.map((item, k) => (
								<li key={item.id}>
									<UpdateCard
										item={item}
										priority={group.start + k < EAGER}
										words={words}
									/>
								</li>
							))}
						</ol>
					</section>
				);
			})}
		</div>
	);
}
