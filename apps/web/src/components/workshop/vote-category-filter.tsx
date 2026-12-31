import type { Route } from "next";
import Link from "next/link";

import { filterChipClass } from "@/components/site/filter-chip";
import { VOTE_CATEGORIES } from "./shared";
import type { VoteCategory } from "./types";

const FILTERS: { label: string; value: VoteCategory | undefined }[] = [
	{ label: "All", value: undefined },
	{ label: "Bugs", value: "bug" },
	{ label: "Suggestions", value: "suggestion" },
	{ label: "Other", value: "none" },
];

/** `?category=` of the Voting Board; anything unknown shows every vote. */
export const parseVoteCategory = (
	value: string | undefined
): VoteCategory | undefined =>
	VOTE_CATEGORIES.find((c) => c.value === value)?.value;

/** The Voting Board with one category (or all), keeping the search. */
export function voteBoardHref(
	category: VoteCategory | undefined,
	search: string | undefined
) {
	const query = new URLSearchParams();
	if (search) {
		query.set("search", search);
	}
	if (category) {
		query.set("category", category);
	}
	const qs = query.toString();
	return (qs ? `/forum/votes?${qs}` : "/forum/votes") as Route;
}

/** One category of votes at a time (#399), as links so it works without script. */
export function VoteCategoryFilter({
	category,
	search,
}: {
	category: VoteCategory | undefined;
	search: string | undefined;
}) {
	return (
		<nav aria-label="Vote category" className="mb-6 flex flex-wrap gap-2">
			{FILTERS.map(({ label, value }) => {
				const active = value === category;
				return (
					<Link
						aria-current={active ? "page" : undefined}
						className={filterChipClass(active)}
						href={voteBoardHref(value, search)}
						key={label}
						prefetch={false}
						scroll={false}
					>
						{label}
					</Link>
				);
			})}
		</nav>
	);
}
