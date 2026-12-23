"use client";

import { RowCount } from "@/components/site/nav-row";
import type { NavChild, NavEntry } from "@/config/nav-types";
import { useNavMarks } from "@/hooks/use-nav-marks";

/** The counter after the title of a page in the sidebar's lists (#1559). */
export function NavMark({
	className,
	page,
}: {
	className?: string;
	page: NavChild | NavEntry;
}) {
	const { claim, count } = useNavMarks()([page]);
	return <RowCount claim={claim} className={className} count={count} />;
}

const pageAt = (pages: readonly NavChild[], href: string): NavChild | null => {
	for (const page of pages) {
		const found = page.href === href ? page : pageAt(page.pages ?? [], href);
		if (found) {
			return found;
		}
	}
	return null;
};

/** The `aside` of a flyout over `pages`: the counter of each page in it. */
export function flyoutMark(pages: readonly NavChild[]) {
	return (href: string) => {
		const page = pageAt(pages, href);
		return page ? <NavMark page={page} /> : null;
	};
}
