"use client";

import type { NewsSection } from "@hype/contracts/whats-new";

import { RowCount } from "@/components/site/nav-row";
import { useNews } from "@/hooks/use-news";

/**
 * The sidebar's counter on a tab or link inside a page (#1559): which of the
 * page's views holds the new things.
 */
export function SectionCount({
	className,
	sections,
}: {
	className?: string;
	sections: readonly NewsSection[];
}) {
	const found = (useNews()?.sections ?? []).filter((one) =>
		sections.includes(one.id)
	);
	return (
		<RowCount
			claim={found.some((one) => one.claim)}
			className={className}
			count={found.reduce((sum, one) => sum + one.count, 0)}
		/>
	);
}
