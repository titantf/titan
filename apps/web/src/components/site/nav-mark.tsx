"use client";

import { RowCount } from "@/components/site/nav-row";
import type { NavChild, NavEntry } from "@/config/nav-types";
import { useNavMarks } from "@/hooks/use-nav-marks";

import { NewTrail } from "./new-badge";

/**
 * What a menu row has after its title: its counter (#1559), and whether it or
 * something under it is new (#2914). `head` is off for a submenu.
 */
export function NavMark({
	className,
	head,
	page,
}: {
	className?: string;
	head?: boolean;
	page: NavChild | NavEntry;
}) {
	const mark = useNavMarks()([page]);
	const counted = mark.claim || mark.count > 0;
	return (
		<>
			<RowCount className={className} {...mark} />
			<NewTrail
				className={counted ? "ml-1.5" : className}
				counted={counted}
				head={head}
				row={page}
			/>
		</>
	);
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

/** The `aside` of a flyout over `pages`: the marks of each page in it. */
export function flyoutMark(pages: readonly NavChild[]) {
	return (href: string) => {
		const page = pageAt(pages, href);
		return page ? <NavMark page={page} /> : null;
	};
}
