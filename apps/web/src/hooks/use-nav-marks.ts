"use client";

import { pruneTree } from "@/components/site/nav-flyout-model";
import { placeOfMark } from "@/config/mark-places";
import { isNavVisible, type NavFlags } from "@/config/nav-rules";
import type { NavChild } from "@/config/nav-types";
import { useFlags } from "@/hooks/use-flags";
import { useMe } from "@/hooks/use-me";
import { useNews } from "@/hooks/use-news";
import { FESTIVE_NAV, festiveNavAt } from "@/lib/festive-nav";
import { type Mark, marksByHref, sumMarks } from "@/lib/nav-marks";
import { viewerOf } from "@/lib/staff-role";

/** A row of the menus, or a festive one, which has no pages. */
interface MarkedRow {
	children?: NavChild[];
	href: string;
	pages?: NavChild[];
}

/**
 * The pages of a menu this viewer may open, at every depth. A palette-only
 * page (#1334) has no row.
 */
export const visiblePages = (
	pages: readonly NavChild[],
	viewer: { role?: string | null } | null,
	flags: NavFlags
): NavChild[] =>
	pruneTree(
		pages,
		(page) => !page.paletteOnly && isNavVisible(page, viewer, flags)
	);

/** The row of each mark now: in season Advent has a row of its own (#1334). */
function placeNow(): (href: string) => string {
	const festive = new Set<string>(
		festiveNavAt(Date.now()).map((id) => FESTIVE_NAV[id].href)
	);
	return (href) => (festive.has(href) ? href : placeOfMark(href));
}

/**
 * The counter of sidebar entries (#1559): one entry's own and its pages', or
 * the sum of several. Pages this viewer cannot open do not count, and a page
 * without a row is marked on the row above it (#1869).
 */
export function useNavMarks(): (rows: readonly MarkedRow[]) => Mark {
	const { data: me } = useMe();
	const flags = useFlags();
	const news = useNews();
	const viewer = viewerOf(me);
	const marks = marksByHref(news, me?.newItems ?? 0, placeNow());
	const pages = (list: NavChild[] = []) => visiblePages(list, viewer, flags);
	return (rows) =>
		sumMarks(
			rows.map((row) => ({
				children: pages(row.children),
				href: row.href,
				pages: pages(row.pages),
			})),
			marks
		);
}
