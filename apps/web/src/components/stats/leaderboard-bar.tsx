"use client";

import { SubNav, type SubNavItem } from "@/components/site/sub-nav";
import { SubNavMore } from "@/components/site/sub-nav-more";

/**
 * The bar of the leaderboards. It has more boards than a page is wide: what
 * does not fit goes under More, as on a profile.
 */
export function LeaderboardBar({
	items,
	keepQuery,
}: {
	items: SubNavItem[];
	/** Search params carried over to every link (the board's scope). */
	keepQuery: string[];
}) {
	return (
		<SubNav
			items={items}
			keepQuery={keepQuery}
			label="Leaderboards"
			more={SubNavMore}
			scroll={false}
		/>
	);
}
